"""Check every learning-resource link in data/curated/learning_resources.csv (run on YOUR computer).

    python -m scripts.check_resource_links            # report only
    python -m scripts.check_resource_links --write    # also set page_checked = today for links that work

    docker compose exec backend python -m scripts.check_resource_links --write   (while start.bat is running)

A link "works" when it answers 2xx after redirects. Broken links keep an empty page_checked and are
listed so you can fix or drop them; nothing is deleted automatically. The validator warns about rows
whose page_checked is empty. The curated list is CGU-approved; this only records which pages still open.

Also writes data/curated/learning_resources_link_report.csv (url, status, final_url, checked) for the
thesis appendix. Some sites refuse automated requests (403/429); open those by hand and, if they work,
type the date into page_checked yourself.
"""
import argparse
import csv
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.config import get_settings  # noqa: E402

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; SkillPathLK-link-check/1.0; university research project)"}


def check(url: str) -> tuple[str, str]:
    try:
        with httpx.Client(follow_redirects=True, timeout=20, headers=HEADERS) as c:
            r = c.head(url)
            if r.status_code in (403, 404, 405, 501) or r.status_code >= 500:  # many sites reject HEAD
                r = c.get(url)
            return str(r.status_code), str(r.url)
    except httpx.HTTPError as e:
        return f"error: {type(e).__name__}", ""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="set page_checked to today for links that work")
    a = ap.parse_args()
    path = get_settings().curated_dir / "learning_resources.csv"
    with path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        cols, rows = reader.fieldnames, list(reader)

    urls = sorted({r["url"] for r in rows})
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = dict(zip(urls, pool.map(check, urls)))

    today = date.today().isoformat()
    ok = {u for u, (status, _) in results.items() if status.startswith("2")}
    for u in urls:
        status, final = results[u]
        mark = "ok " if u in ok else "BAD"
        print(f"{mark} {status:>18}  {u}" + (f"  -> {final}" if final and final.rstrip('/') != u.rstrip('/') else ""))

    report = path.with_name("learning_resources_link_report.csv")
    with report.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["url", "status", "final_url", "checked"])
        for u in urls:
            w.writerow([u, *results[u], today])

    if a.write:
        for r in rows:
            if r["url"] in ok:
                r["page_checked"] = today
        with path.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols, lineterminator="\n")
            w.writeheader()
            w.writerows(rows)

    bad = len(urls) - len(ok)
    print(f"\n{len(ok)} of {len(urls)} links work; {bad} need a manual look. Report: {report}")
    if a.write:
        print(f"page_checked set to {today} for working links in {path.name}. Run scripts.load_reference_data again "
              "to load new rows (rows already in the database are not changed).")


if __name__ == "__main__":
    main()
