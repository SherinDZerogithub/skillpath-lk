"""Convert the student annotation sheet (character offsets) into BIO JSONL for training/evaluation.

Input : data/curated/student_annotations_to_collect.csv  (one row per annotated skill mention;
        rows with the same document_id share the same `text`; an unannotated document has one row
        with empty span fields so it still counts as a negative example)
Output: data/curated/student_annotations.jsonl  (tokens, tags, source, split, document_id, esco_uris)

Only rows with annotation_status == 'reviewed' and a consent_reference are used.
"""
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOKEN = re.compile(r"\S+")


def to_bio(text: str, spans: list[tuple[int, int]]) -> tuple[list[str], list[str]]:
    tokens, tags = [], []
    for m in TOKEN.finditer(text):
        tag = "O"
        for s, e in spans:
            if m.start() < e and s < m.end():
                tag = "B-SKILL" if m.start() <= s or not tags or tags[-1] == "O" else "I-SKILL"
                break
        tokens.append(m.group(0))
        tags.append(tag)
    return tokens, tags


def main():
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default=str(ROOT / "data" / "curated" / "student_annotations_to_collect.csv"),
                    help="use data/demo/student_annotations_demo.csv to test the pipeline with synthetic data")
    ap.add_argument("--output", default=str(ROOT / "data" / "curated" / "student_annotations.jsonl"))
    a = ap.parse_args()
    src = Path(a.input)
    docs = defaultdict(list)
    with src.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["annotation_status"] == "reviewed" and r["consent_reference"]:
                docs[r["document_id"]].append(r)
    out = Path(a.output)
    with out.open("w", encoding="utf-8") as f:
        for doc_id, rows in sorted(docs.items()):
            spans = [(int(r["span_start_inclusive"]), int(r["span_end_exclusive"])) for r in rows if r["span_start_inclusive"]]
            tokens, tags = to_bio(rows[0]["text"], spans)
            uris = sorted({r["esco_skill_uri_or_unmapped"] for r in rows if r["esco_skill_uri_or_unmapped"].startswith("http")})
            f.write(json.dumps({"document_id": doc_id, "source": rows[0]["source_type"], "split": rows[0]["split"],
                                "tokens": tokens, "tags": tags, "esco_uris": uris}) + "\n")
    print(f"Wrote {len(docs)} documents to {out}")


if __name__ == "__main__":
    main()
