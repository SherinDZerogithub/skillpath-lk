"""Download the open datasets the later build steps need, on YOUR computer.

    docker compose run --rm fetch-data          (Windows: fetch-data.bat)

Writes everything to data/external/<name>/ plus data/external/manifest.json (URL, licence, date,
SHA-256 of each file) for the thesis appendix. Safe to run again: finished downloads are skipped.

| name                     | used in | licence      |
| onet-interests           | Step 3  | CC BY 4.0    |  RIASEC profile of every O*NET occupation
| techwolf-skill-extraction-tech     | Step 5 | CC BY 4.0 | ESCO-labelled SkillSpan TECH spans
| techwolf-skill-extraction-house    | Step 5 | CC BY 4.0 | second ESCO-labelled job-ad test set
| techwolf-skill-extraction-techwolf | Step 5 | CC BY 4.0 | sentence-level ESCO labels
| techwolf-synthetic-esco-sentences  | Step 5 | see its card | 138K (sentence, ESCO skill) pairs, ~19 MB
"""
import hashlib
import io
import json
import sys
import zipfile
from datetime import date
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import get_settings  # noqa: E402

OUT = get_settings().reference_dir.parent / "external"

ONET_ZIP = "https://www.onetcenter.org/dl_files/database/db_30_3_text.zip"
HF_DATASETS = {
    "techwolf-skill-extraction-tech": "TechWolf/skill-extraction-tech",
    "techwolf-skill-extraction-house": "TechWolf/skill-extraction-house",
    "techwolf-skill-extraction-techwolf": "TechWolf/skill-extraction-techwolf",
    "techwolf-synthetic-esco-sentences": "TechWolf/Synthetic-ESCO-skill-sentences",
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_onet_interests(manifest: dict) -> None:
    folder = OUT / "onet-interests"
    target = folder / "Interests.txt"
    if not target.exists():
        print("Downloading O*NET 30.3 text database (~13 MB) for Interests.txt ...")
        r = httpx.get(ONET_ZIP, follow_redirects=True, timeout=120)
        r.raise_for_status()
        folder.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            for name in z.namelist():
                base = name.rsplit("/", 1)[-1]
                if base in ("Interests.txt", "Interests Illustrative Activities.txt", "Read Me.txt"):
                    (folder / base).write_bytes(z.read(name))
    manifest["onet-interests"] = {
        "source": ONET_ZIP, "licence": "CC BY 4.0 (credit: O*NET 30.3 Database, USDOL/ETA)",
        "files": {p.name: sha256(p) for p in sorted(folder.glob("*.txt"))},
    }


def fetch_hf(name: str, repo: str, manifest: dict) -> None:
    from huggingface_hub import snapshot_download

    folder = OUT / name
    print(f"Downloading {repo} from Hugging Face ...")
    snapshot_download(repo_id=repo, repo_type="dataset", local_dir=folder)
    files = {str(p.relative_to(folder)).replace("\\", "/"): sha256(p)
             for p in sorted(folder.rglob("*")) if p.is_file() and ".cache" not in p.parts}
    manifest[name] = {"source": f"https://huggingface.co/datasets/{repo}", "licence": "see README.md in the folder",
                      "files": files}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    mf_path = OUT / "manifest.json"
    manifest = json.loads(mf_path.read_text()) if mf_path.exists() else {}
    failed = []
    jobs = [("onet-interests", lambda: fetch_onet_interests(manifest))]
    jobs += [(n, (lambda n=n, r=r: fetch_hf(n, r, manifest))) for n, r in HF_DATASETS.items()]
    for name, job in jobs:
        try:
            job()
            manifest[name]["retrieved_date"] = date.today().isoformat()
            print(f"  ok  {name}")
        except Exception as e:  # keep going: one blocked site should not stop the rest
            failed.append(name)
            print(f"  FAILED {name}: {e}")
    mf_path.write_text(json.dumps(manifest, indent=2))
    print(f"\nSaved to {OUT}. Manifest: {mf_path}")
    if failed:
        print("Failed:", ", ".join(failed), "- check your internet connection and run again.")
        sys.exit(1)


if __name__ == "__main__":
    main()
