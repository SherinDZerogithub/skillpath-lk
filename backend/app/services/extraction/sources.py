"""Objective 1: the three student evidence pipelines.

* GitHub      - public REST API for a student-supplied username (languages, topics, README text).
* LinkedIn    - files the student downloads from LinkedIn themselves and uploads: the "Get a copy of
                your data" ZIP export or the profile "Save to PDF" file. LinkedIn's User Agreement
                forbids scraping, so the app never logs in to or crawls LinkedIn.
* Certificate - uploaded PDF; text layer via pypdf, optional OCR via pytesseract for scans.
Each pipeline returns plain text documents tagged with their source, which the SkillExtractor reads.
"""
from __future__ import annotations

import base64
import csv
import io
import json
import zipfile
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import httpx

GITHUB_API = "https://api.github.com"
USERNAME = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


@dataclass
class SourceDocument:
    source: str        # github | linkedin | certificate
    ref: str           # repo name, "pasted text", file name
    text: str
    # Structured facts GitHub reports (repository languages and topics). They are looked up whole
    # in the ESCO alias list instead of being searched for in free text, so they are more reliable.
    signals: list[tuple[str, str]] = field(default_factory=list)   # (kind, value): language | topic | skill
    url: str = ""


class GitHubRateLimited(Exception):
    """GitHub refused because the hourly request limit was used up."""

    def __init__(self, reset_at: datetime | None):
        super().__init__("GitHub rate limit reached")
        self.reset_at = reset_at


# Scans are cached for a while so that "scan again" or a second student on the same account does not
# spend the 60-requests-an-hour allowance GitHub gives without a token.
CACHE_SECONDS = 30 * 60
_cache: dict[str, tuple[float, list[SourceDocument]]] = {}


# Repositories never scanned: this project's own README lists every technology in its stack, which
# says nothing about what the student can do.
SKIPPED_REPOS = frozenset({"skillpath-lk"})

# README sections that describe how to set a project up rather than what it does: tool names there
# ("iOS Simulator", "Android Studio", "Docker") are things a reader needs, not skills the author used.
SETUP_HEADING = re.compile(
    r"\b(set\s?up|install\w*|getting\s+started|quick\s?start|prerequisites?|requirements|"
    r"run(ning)?|how\s+to\s+(run|start|use)|local\s+development|development\s+environment)\b", re.I)
MD_HEADING = re.compile(r"^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$")
HTML_HEADING = re.compile(r"^\s*<h([1-6])[^>]*>(.*?)(</h\1>)?\s*$", re.I)
FENCE = re.compile(r"^\s{0,3}(```|~~~)")
BADGE = re.compile(r"shields\.io|badge|skillicons\.dev|!\[[^\]]*\]\(|<img\b", re.I)


def clean_readme(text: str) -> str:
    """README text worth searching for skills: no setup/install sections, code blocks or badge lines."""
    out: list[str] = []
    fence = None            # the fence that opened the current code block
    skip_level = None       # heading level of the setup section being skipped
    for line in text.splitlines():
        if fence:
            if line.strip().startswith(fence):
                fence = None
            continue
        m = FENCE.match(line)
        if m:
            fence = m.group(1)
            continue
        heading = MD_HEADING.match(line) or HTML_HEADING.match(line)
        if heading:
            level = len(heading.group(1)) if heading.group(1).startswith("#") else int(heading.group(1))
            title = re.sub(r"<[^>]+>", " ", heading.group(2))
            if skip_level is not None and level > skip_level:
                continue
            skip_level = level if SETUP_HEADING.search(title) else None
            if skip_level is not None:
                continue
        elif skip_level is not None:
            continue
        if BADGE.search(line):
            continue
        out.append(re.sub(r"`[^`]*`", " ", line))   # inline code: commands and paths
    return "\n".join(out)


def _signals(languages, topics) -> list[tuple[str, str]]:
    return [("language", lang) for lang in languages] + [("topic", t.replace("-", " ")) for t in topics]


def github_demo_documents(username: str, demo_dir: Path) -> list[SourceDocument] | None:
    """Offline demo profiles for development and supervisor demos (no network, no real accounts).

    A username starting with "demo-" is read from <demo_dir>/<username>.json:
    {"repos": [{"name", "description", "topics": [], "languages": [], "readme"}]}
    """
    if not username.startswith("demo-"):
        return None
    path = demo_dir / f"{username}.json"
    if not path.exists():
        raise ValueError(f"No demo GitHub profile named {username}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return [SourceDocument("github", r["name"], "\n".join(p for p in [
        r["name"].replace("-", " ").replace("_", " "), r.get("description", ""), clean_readme(r.get("readme", ""))] if p),
        _signals(r.get("languages", []), r.get("topics", []))) for r in data["repos"]
        if r["name"].lower() not in SKIPPED_REPOS]


def _raise_for_github(resp: httpx.Response, strict: bool = True) -> None:
    """Rate limits always raise; other errors only when strict (a repo without a README is normal)."""
    if resp.status_code in (403, 429) and (resp.headers.get("x-ratelimit-remaining") == "0" or resp.status_code == 429):
        reset = resp.headers.get("x-ratelimit-reset")
        raise GitHubRateLimited(datetime.fromtimestamp(int(reset), timezone.utc) if reset and reset.isdigit() else None)
    if strict:
        resp.raise_for_status()


def github_documents(username: str, token: str | None = None, max_repos: int = 15,
                     client: httpx.Client | None = None, demo_dir: Path | None = None,
                     refresh: bool = False, allow_demo_github: bool = False) -> list[SourceDocument]:
    if not USERNAME.match(username):
        raise ValueError("Not a valid GitHub username")
    if allow_demo_github and demo_dir is not None:
        demo = github_demo_documents(username, demo_dir)
        if demo is not None:
            return demo
    key = username.lower()
    if client is None and not refresh and key in _cache and time.time() - _cache[key][0] < CACHE_SECONDS:
        return _cache[key][1]
    docs = _fetch_github(username, token, max_repos, client)
    if client is None:
        now = time.time()
        for k in [k for k, (at, _) in _cache.items() if now - at >= CACHE_SECONDS]:
            del _cache[k]   # keep the cache from growing for ever on a long-running server
        _cache[key] = (now, docs)
    return docs


def _fetch_github(username: str, token: str | None, max_repos: int, client: httpx.Client | None) -> list[SourceDocument]:
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    own = client is None
    client = client or httpx.Client(base_url=GITHUB_API, headers=headers, timeout=15)
    try:
        profile = client.get(f"/users/{username}")
        if profile.status_code == 404:
            raise ValueError(f"No GitHub user or organization called \"{username}\". Check the spelling.")
        _raise_for_github(profile)
        # Personal accounts and organizations both work (an organization can hold demo/test repos).
        listing = (f"/orgs/{username}/repos" if profile.json().get("type") == "Organization"
                   else f"/users/{username}/repos")
        repos = client.get(listing, params={"per_page": 100, "sort": "pushed", "type": "public"})
        _raise_for_github(repos)
        docs = []
        for repo in [r for r in repos.json()
                     if not r.get("fork") and r["name"].lower() not in SKIPPED_REPOS][:max_repos]:
            name = repo["name"]
            parts = [name.replace("-", " ").replace("_", " "), repo.get("description") or ""]
            langs = client.get(f"/repos/{username}/{name}/languages")
            _raise_for_github(langs, strict=False)
            languages = list(langs.json().keys()) if langs.status_code == 200 else []
            readme = client.get(f"/repos/{username}/{name}/readme")
            _raise_for_github(readme, strict=False)   # 404 = repo has no README, which is fine
            if readme.status_code == 200 and readme.json().get("encoding") == "base64":
                raw = base64.b64decode(readme.json()["content"]).decode("utf-8", "ignore")
                parts.append(clean_readme(raw)[:20000])
            docs.append(SourceDocument("github", name, "\n".join(p for p in parts if p),
                                       _signals(languages, repo.get("topics") or []), repo.get("html_url") or ""))
        return docs
    finally:
        if own:
            client.close()


def linkedin_document(pasted_text: str) -> SourceDocument:
    text = pasted_text.strip()
    if not text:
        raise ValueError("Paste the Skills / Experience / Licenses sections from your own LinkedIn profile")
    return SourceDocument("linkedin", "pasted text", text[:50000])


# LinkedIn data export ("Settings > Data privacy > Get a copy of your data"): the CSV files that
# describe the student's own skills and experience, and the columns read from each. Everything else in
# the archive (messages, connections, ...) is never opened.
LINKEDIN_EXPORT_FILES = {
    "skills.csv": ("Skills list", ["Name"]),
    "certifications.csv": ("Certifications", ["Name", "Authority"]),
    "positions.csv": ("Positions", ["Title", "Company Name", "Description"]),
    "projects.csv": ("Projects", ["Title", "Description"]),
    "education.csv": ("Education", ["Degree Name", "School Name", "Notes", "Activities"]),
    "courses.csv": ("Courses", ["Name"]),
    "profile.csv": ("Profile", ["Headline", "Summary"]),
}
MAX_MEMBER = 2 * 1024 * 1024


def _read_linkedin_csv(raw: bytes, columns: list[str]) -> list[dict]:
    lines = raw.decode("utf-8-sig", "ignore").splitlines()
    # Some export files start with a "Notes:" paragraph before the header row: start at the row that
    # names one of the expected columns.
    wanted = {c.lower() for c in columns}
    start = next((i for i, line in enumerate(lines)
                  if wanted & {f.strip().lower() for f in next(csv.reader([line]), [])}), 0)
    return list(csv.DictReader(io.StringIO("\n".join(lines[start:]))))


def linkedin_documents(filename: str, data: bytes) -> list[SourceDocument]:
    """The student's own LinkedIn data: the export ZIP (or one CSV from it), or the profile PDF."""
    name = filename.lower()
    if data[:5] == b"%PDF-":
        doc = pdf_text(data, max_pages=10)
        if len(doc.strip()) < 20:
            raise ValueError("That PDF has no readable text. On your LinkedIn profile use More > Save to PDF.")
        return [SourceDocument("linkedin", "Profile PDF", doc[:50000])]
    members: dict[str, bytes] = {}
    if data[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for info in z.infolist():
                    base = info.filename.rsplit("/", 1)[-1].lower()
                    if base in LINKEDIN_EXPORT_FILES and info.file_size <= MAX_MEMBER:
                        members[base] = z.read(info)
        except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, RuntimeError, EOFError, OSError) as e:
            # damaged, password-protected or unsupported-compression archives: a 400, not a 500
            raise ValueError("That ZIP file is damaged or locked. Download your LinkedIn data again.") from e
    elif name.endswith(".csv"):
        base = name.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
        members[base if base in LINKEDIN_EXPORT_FILES else "skills.csv"] = data[:MAX_MEMBER]
    else:
        raise ValueError("Upload the ZIP file from LinkedIn's \"Get a copy of your data\", or your profile PDF.")
    if not members:
        raise ValueError("No skills or experience found in that ZIP. Is it the LinkedIn data export? "
                         "Ask LinkedIn for Profile, Skills, Positions, Certifications and Education.")
    docs = []
    for base, raw in members.items():
        ref, columns = LINKEDIN_EXPORT_FILES[base]
        rows = _read_linkedin_csv(raw, columns)
        if base == "skills.csv":
            names = [r.get("Name", "").strip() for r in rows if r.get("Name", "").strip()]
            if names:
                docs.append(SourceDocument("linkedin", ref, "\n".join(names), [("skill", n) for n in names]))
            continue
        lines = [" - ".join(v.strip() for c in columns if (v := r.get(c) or "").strip()) for r in rows]
        text = "\n".join(line for line in lines if line)
        if text:
            docs.append(SourceDocument("linkedin", ref, text[:50000]))
    if not docs:
        raise ValueError("The LinkedIn files were empty. Add skills or positions to your LinkedIn profile first.")
    order = list(LINKEDIN_EXPORT_FILES.values())
    return sorted(docs, key=lambda d: [r for r, _ in order].index(d.ref))


PDF_DAMAGED = "That PDF is damaged or can't be read. Try saving or exporting it again."
PDF_ENCRYPTED = "That PDF is password-protected. Remove the password and upload it again."


def pdf_text(data: bytes, max_pages: int = 5) -> str:
    """Text layer of the first pages. Any PDF that can't be read raises ValueError (a 400, not a 500)."""
    from pypdf import PdfReader
    from pypdf.errors import FileNotDecryptedError

    # A corrupt file can fail in many ways (pypdf's own errors, KeyError, struct.error,
    # RecursionError, ...), either when opening it or only once a page is read, so catch broadly.
    try:
        reader = PdfReader(io.BytesIO(data))
    except FileNotDecryptedError as e:
        raise ValueError(PDF_ENCRYPTED) from e
    except Exception as e:
        raise ValueError(PDF_DAMAGED) from e
    if reader.is_encrypted:
        raise ValueError(PDF_ENCRYPTED)
    try:
        return "\n".join((p.extract_text() or "") for p in reader.pages[:max_pages])
    except FileNotDecryptedError as e:
        raise ValueError(PDF_ENCRYPTED) from e
    except Exception as e:
        raise ValueError(PDF_DAMAGED) from e


def certificate_document(filename: str, data: bytes) -> SourceDocument:
    text = ""
    if data[:5] == b"%PDF-":
        text = pdf_text(data)
    if len(text.strip()) < 20:  # scanned PDF or image: try OCR if installed
        try:
            import pytesseract
            from PIL import Image, UnidentifiedImageError

            if data[:5] != b"%PDF-":
                try:
                    image = Image.open(io.BytesIO(data))
                except UnidentifiedImageError as e:
                    raise ValueError("That file isn't a readable PDF or image.") from e
                text = pytesseract.image_to_string(image)
        except ImportError:
            pass
    if not text.strip():
        raise ValueError("No readable text found. Upload a text-based PDF, or install OCR support (see README).")
    return SourceDocument("certificate", filename, text[:50000])
