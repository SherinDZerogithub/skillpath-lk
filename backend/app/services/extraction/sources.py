"""Objective 1: the three student evidence pipelines.

* GitHub      - public REST API for a student-supplied username (languages, topics, README text).
* LinkedIn    - text the student pastes themselves (LinkedIn's User Agreement forbids scraping).
* Certificate - uploaded PDF; text layer via pypdf, optional OCR via pytesseract for scans.
Each pipeline returns plain text documents tagged with their source, which the SkillExtractor reads.
"""
from __future__ import annotations

import base64
import io
import json
import re
from dataclasses import dataclass
from pathlib import Path

import httpx

GITHUB_API = "https://api.github.com"
USERNAME = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


@dataclass
class SourceDocument:
    source: str        # github | linkedin | certificate
    ref: str           # repo name, "pasted text", file name
    text: str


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
        r["name"].replace("-", " ").replace("_", " "), r.get("description", ""), *r.get("topics", []),
        *r.get("languages", []), r.get("readme", "")] if p)) for r in data["repos"]]


def github_documents(username: str, token: str | None = None, max_repos: int = 15,
                     client: httpx.Client | None = None, demo_dir: Path | None = None) -> list[SourceDocument]:
    if not USERNAME.match(username):
        raise ValueError("Not a valid GitHub username")
    if demo_dir is not None:
        demo = github_demo_documents(username, demo_dir)
        if demo is not None:
            return demo
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    own = client is None
    client = client or httpx.Client(base_url=GITHUB_API, headers=headers, timeout=15)
    try:
        profile = client.get(f"/users/{username}")
        if profile.status_code == 404:
            raise ValueError("GitHub user or organization not found")
        profile.raise_for_status()
        # Personal accounts and organizations both work (an organization can hold demo/test repos).
        listing = (f"/orgs/{username}/repos" if profile.json().get("type") == "Organization"
                   else f"/users/{username}/repos")
        repos = client.get(listing, params={"per_page": 100, "sort": "pushed", "type": "public"})
        repos.raise_for_status()
        docs = []
        for repo in [r for r in repos.json() if not r.get("fork")][:max_repos]:
            name = repo["name"]
            parts = [name.replace("-", " ").replace("_", " "), repo.get("description") or ""]
            parts += repo.get("topics") or []
            langs = client.get(f"/repos/{username}/{name}/languages")
            if langs.status_code == 200:
                parts += list(langs.json().keys())
            readme = client.get(f"/repos/{username}/{name}/readme")
            if readme.status_code == 200 and readme.json().get("encoding") == "base64":
                parts.append(base64.b64decode(readme.json()["content"]).decode("utf-8", "ignore")[:20000])
            docs.append(SourceDocument("github", name, "\n".join(p for p in parts if p)))
        return docs
    finally:
        if own:
            client.close()


def linkedin_document(pasted_text: str) -> SourceDocument:
    text = pasted_text.strip()
    if not text:
        raise ValueError("Paste the Skills / Experience / Licenses sections from your own LinkedIn profile")
    return SourceDocument("linkedin", "pasted text", text[:50000])


def certificate_document(filename: str, data: bytes) -> SourceDocument:
    text = ""
    if data[:5] == b"%PDF-":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        text = "\n".join((p.extract_text() or "") for p in reader.pages[:5])
    if len(text.strip()) < 20:  # scanned PDF or image: try OCR if installed
        try:
            import pytesseract
            from PIL import Image

            if data[:5] != b"%PDF-":
                text = pytesseract.image_to_string(Image.open(io.BytesIO(data)))
        except ImportError:
            pass
    if not text.strip():
        raise ValueError("No readable text found. Upload a text-based PDF, or install OCR support (see README).")
    return SourceDocument("certificate", filename, text[:50000])
