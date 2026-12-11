"""Download the open datasets the later build steps need, on YOUR computer.

    docker compose run --rm fetch-data          (Windows: fetch-data.bat)

Writes everything to data/external/<name>/ plus data/external/manifest.json (URL, licence, date,
SHA-256 of each file) for the thesis appendix. Safe to run again: finished downloads are skipped.

| name                     | used in | licence      |
| onet-interests           | Step 3  | CC BY 4.0    |  RIASEC profile of every O*NET occupation
| techwolf-skill-extraction-tech     | Step 5 | CC BY 4.0 | ESCO-labelled SkillSpan TECH spans (test + validation)
| techwolf-skill-extraction-house    | Step 5 | CC BY 4.0 | second ESCO-labelled job-ad set (test + validation)
| techwolf-skill-extraction-techwolf | Step 5 | CC BY 4.0 | sentence-level ESCO labels (test only)
| techwolf-synthetic-esco-sentences  | Step 5 | CC BY 4.0 | 138,260 (sentence, ESCO skill) pairs, ~19 MB

All four TechWolf sets are labelled with ESCO **v1.1.0** preferred labels (text, not URIs); the project
uses ESCO v1.2.0. ml/eval_techwolf.py maps labels to v1.2.0 URIs and reports what could not be mapped.

skill-extraction-tech and -house each have TWO files: test.csv (1.2K / 891 rows) and validation.csv
(293 / 231 rows). Use validation.csv to tune, test.csv to report. They are evaluation sets: do not train
on them. Expected SHA-256 values below are the files verified on 2026-12-09; a mismatch means the
publisher changed the file, so the run warns and records the new hash instead of failing.
"""
import csv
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
ONET_ZIP_SHA256 = "7758ec966fd91895b3d290b83c9f1f1d46730d37fdda4faac67104d1c0d2a780"  # verified 2026-12-09
HF_LICENCE = "CC BY 4.0 (dataset card); cite Decorte et al. 2022 (tech/house) or 2023 (techwolf/synthetic)"
EXPECTED_SHA256 = {  # name -> {file: sha256}, verified 2026-12-09
    "techwolf-skill-extraction-tech": {
        "validation.csv": "7efcc66c2759fe5381152f36d1d1ff473378aa10744d5763b0542776a4c624a6"},
    "techwolf-skill-extraction-house": {
        "validation.csv": "e84104698af544e433364fc07f319f403bce74d21195e090f0671c28634b816f"},
    "techwolf-skill-extraction-techwolf": {
        "test.csv": "f98805f9c18bae6be7f4f8af16737eb2b1e3a48b65132aebf951d44b221e3f49"},
    "techwolf-synthetic-esco-sentences": {
        "dataset.csv": "3217976eeb08e196cc740868a1a2b03e7cfc5897adcf8c9262e1a40a73144393"},
}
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
        got = hashlib.sha256(r.content).hexdigest()
        if got != ONET_ZIP_SHA256:
            print(f"  WARNING O*NET zip SHA-256 {got} differs from the 2026-12-09 copy ({ONET_ZIP_SHA256})")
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
    rows, changed = {}, {}
    for fname, digest in files.items():
        if fname.endswith(".csv"):
            with (folder / fname).open(encoding="utf-8", newline="") as f:
                rows[fname] = sum(1 for _ in csv.DictReader(f))
        expected = EXPECTED_SHA256.get(name, {}).get(fname)
        if expected and expected != digest:
            changed[fname] = expected
            print(f"  WARNING {name}/{fname}: SHA-256 differs from the 2026-12-09 copy (publisher updated it?)")
    print("   ", ", ".join(f"{k}: {v} rows" for k, v in rows.items()))
    manifest[name] = {"source": f"https://huggingface.co/datasets/{repo}", "licence": HF_LICENCE,
                      "esco_version": "v1.1.0 (labels are ESCO preferred labels)", "files": files, "rows": rows,
                      "use": "evaluation only (job ads, not students)" if "extraction" in name
                             else "optional augmentation / mapping evaluation (synthetic, not Sri Lankan evidence)"}
    if changed:
        manifest[name]["sha256_on_2026_12_09"] = changed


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
