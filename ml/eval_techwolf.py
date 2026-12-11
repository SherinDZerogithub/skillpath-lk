"""Objective 1: score the ESCO dictionary baseline on the TechWolf job-ad evaluation sets.

    python -m scripts.fetch_open_datasets           # (backend) downloads data/external/techwolf-*
    python ml/eval_techwolf.py                      # all sets, test splits
    python ml/eval_techwolf.py --split validation   # tune on validation, report test once
    python ml/eval_techwolf.py --synthetic 20000    # also a sample of the synthetic sentences

What it measures (both on JOB ADS, never call these "student" results in Chapter 6):

  A. ESCO mapping of a given span (tech, house): the gold span text is looked up in the alias index.
     hit@k   = gold skill is among the candidates;  acc@1 = exactly one candidate and it is the gold skill.
     This isolates the normalisation step from span finding (the job the DistilBERT model does).
  B. Skill-set per sentence (tech, house, techwolf[, synthetic]): the extractor runs on the raw sentence and
     its ESCO URIs are compared with the gold set (micro precision / recall / F1, ml/metrics.skill_set_prf).
     Ambiguous matches (an alias shared by several skills) are not counted as predictions; their number is
     reported, because in the app the student resolves them.

TechWolf labels are ESCO v1.1.0 preferred labels; the project uses a filtered ESCO v1.2.0 subset (853 ICT
skills). Each gold label is mapped by exact normalised preferred label, then by alias. Gold labels that are
outside the subset can never be predicted, so B is reported twice:
  * "all gold"      - unmappable gold labels count as misses (honest end-to-end number)
  * "in-scope gold" - only gold labels that exist in the project graph (what the baseline could find)
Duplicate rows in the published files (the same sentence/span/label repeated) are counted once.

Writes ml/reports/techwolf_baseline_<split>.json.
"""
from __future__ import annotations

import argparse
import csv
import importlib.util
import json
import random
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

from metrics import skill_set_prf

ROOT = Path(__file__).resolve().parents[1]
NO_SKILL = {"LABEL NOT PRESENT", "UNDERSPECIFIED"}
SETS = {  # name -> (folder in data/external, has span column)
    "tech": ("techwolf-skill-extraction-tech", True),
    "house": ("techwolf-skill-extraction-house", True),
    "techwolf": ("techwolf-skill-extraction-techwolf", False),
}


def _load_dictionary_module():
    """Import backend/app/services/extraction/dictionary.py directly: it has no app dependencies, and this
    keeps the evaluation identical to the extractor the API uses without installing the backend."""
    path = ROOT / "backend" / "app" / "services" / "extraction" / "dictionary.py"
    spec = importlib.util.spec_from_file_location("skillpath_dictionary", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod  # dataclasses needs the module registered
    spec.loader.exec_module(mod)
    return mod


D = _load_dictionary_module()


def read_csv(path: Path) -> list[dict]:
    csv.field_size_limit(1 << 24)
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


class LabelMapper:
    """ESCO v1.1.0 label text -> project ESCO v1.2.0 skill URIs."""

    def __init__(self, esco_dir: Path):
        self.preferred: dict[str, set[str]] = defaultdict(set)
        self.alias: dict[str, set[str]] = defaultdict(set)
        for s in read_csv(esco_dir / "skills.csv"):
            self.preferred[D.normalise(s["preferredLabel"])].add(s["conceptUri"])
        self.aliases = [(a["alias"], a["skill_uri"]) for a in read_csv(esco_dir / "skill_aliases.csv")]
        for alias, uri in self.aliases:
            self.alias[D.normalise(alias)].add(uri)

    def map(self, label: str) -> tuple[str, str | None]:
        """Returns (status, uri): status is no_skill | preferred | alias | ambiguous | out_of_scope."""
        label = (label or "").strip()
        if not label or label.upper() in NO_SKILL:
            return "no_skill", None
        key = D.normalise(label)
        for status, index in (("preferred", self.preferred), ("alias", self.alias)):
            uris = index.get(key)
            if uris and len(uris) == 1:
                return status, next(iter(uris))
            if uris:
                return "ambiguous", None
        return "out_of_scope", None


def unique_rows(rows: list[dict], has_span: bool) -> list[dict]:
    seen, out = set(), []
    for r in rows:
        key = (r["sentence"], r.get("span") if has_span else None, r["label"])
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


def evaluate_set(rows: list[dict], has_span: bool, mapper: LabelMapper, extractor) -> dict:
    rows = unique_rows(rows, has_span)
    status_count: dict[str, int] = defaultdict(int)
    unmapped: dict[str, int] = defaultdict(int)
    gold_all: dict[str, set[str]] = defaultdict(set)     # sentence -> gold labels (mapped URI or "?label")
    for r in rows:
        status, uri = mapper.map(r["label"])
        status_count[status] += 1
        gold_all.setdefault(r["sentence"], set())
        if status == "no_skill":
            continue
        if uri is None:
            unmapped[r["label"].strip()] += 1
            gold_all[r["sentence"]].add("?" + r["label"].strip())
        else:
            gold_all[r["sentence"]].add(uri)

    result: dict = {"rows_unique": len(rows), "sentences": len(gold_all), "label_mapping": dict(status_count),
                    "top_unmapped_labels": sorted(unmapped.items(), key=lambda x: -x[1])[:25]}

    if has_span:  # A. span -> ESCO
        n = hit = acc = covered = 0
        for r in rows:
            status, uri = mapper.map(r["label"])
            if uri is None:
                continue
            n += 1
            cands = extractor.lookup(r["span"])
            covered += bool(cands)
            hit += uri in cands
            acc += cands == [uri]
        result["span_mapping"] = {"spans_with_in_scope_gold": n,
                                  "alias_found": round(covered / n, 4) if n else None,
                                  "hit_at_k": round(hit / n, 4) if n else None,
                                  "acc_at_1": round(acc / n, 4) if n else None}

    # B. skill-set per sentence
    sentences = sorted(gold_all)
    preds, ambiguous = [], 0
    for s in sentences:
        found = set()
        for c in extractor.extract(s):
            if len(c.skill_uris) == 1:
                found.add(c.skill_uris[0])
            else:
                ambiguous += 1
        preds.append(found)
    gold_in_scope = [{g for g in gold_all[s] if not g.startswith("?")} for s in sentences]
    result["skill_set_all_gold"] = skill_set_prf([gold_all[s] for s in sentences], preds).as_dict()
    result["skill_set_in_scope_gold"] = skill_set_prf(gold_in_scope, preds).as_dict()
    result["ambiguous_matches_not_counted"] = ambiguous
    return result


def synthetic_rows(path: Path, sample: int, seed: int = 13) -> list[dict]:
    rows = [{"sentence": r["sentence"], "label": r["skill"]} for r in read_csv(path)]
    random.Random(seed).shuffle(rows)
    return rows[:sample]


def main(argv: list[str] | None = None) -> dict:
    ap = argparse.ArgumentParser()
    ap.add_argument("--external", type=Path, default=ROOT / "data" / "external")
    ap.add_argument("--esco", type=Path, default=ROOT / "data" / "reference" / "esco")
    ap.add_argument("--split", choices=["test", "validation"], default="test")
    ap.add_argument("--synthetic", type=int, default=0, help="also score N random synthetic sentences (0 = skip)")
    ap.add_argument("--out", type=Path, default=ROOT / "ml" / "reports")
    a = ap.parse_args(argv)

    mapper = LabelMapper(a.esco)
    # Same settings as the app (free-text stopwords, short-name rules), so the numbers describe the real baseline.
    extractor = D.DictionaryExtractor(mapper.aliases, stopwords=D.FREE_TEXT_STOPWORDS)
    report: dict = {"evaluated": date.today().isoformat(), "split": a.split, "data": "job ads (TechWolf / SkillSpan), not students",
                    "method": "ESCO dictionary baseline", "esco_gold": "v1.1.0 labels mapped to project ESCO v1.2.0 subset",
                    "sets": {}}
    missing = []
    for name, (folder, has_span) in SETS.items():
        f = a.external / folder / f"{a.split}.csv"
        if not f.exists():
            missing.append(str(f))
            continue
        report["sets"][name] = evaluate_set(read_csv(f), has_span, mapper, extractor)
    if a.synthetic:
        f = a.external / "techwolf-synthetic-esco-sentences" / "dataset.csv"
        if f.exists():
            report["sets"]["synthetic_sample"] = {"sample": a.synthetic,
                                                  **evaluate_set(synthetic_rows(f, a.synthetic), False, mapper, extractor)}
        else:
            missing.append(str(f))
    if missing:
        print("Not found (run: docker compose run --rm fetch-data):\n  " + "\n  ".join(missing))
    if not report["sets"]:
        sys.exit(1)

    a.out.mkdir(parents=True, exist_ok=True)
    out = a.out / f"techwolf_baseline_{a.split}.json"
    out.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\nESCO dictionary baseline on TechWolf job ads ({a.split}) - NOT student data\n")
    print(f"{'set':<17}{'sentences':>10}{'in-scope labels':>17}{'span hit@k':>12}{'P':>8}{'R':>8}{'F1':>8}{'F1 in-scope':>13}")
    for name, r in report["sets"].items():
        m = r["label_mapping"]
        labelled = sum(v for k, v in m.items() if k != "no_skill")
        in_scope = m.get("preferred", 0) + m.get("alias", 0)
        sm = r.get("span_mapping", {}).get("hit_at_k")
        allg, insc = r["skill_set_all_gold"], r["skill_set_in_scope_gold"]
        print(f"{name:<17}{r['sentences']:>10}{f'{in_scope}/{labelled}':>17}{'-' if sm is None else f'{sm:.3f}':>12}"
              f"{allg['precision']:>8.3f}{allg['recall']:>8.3f}{allg['f1']:>8.3f}{insc['f1']:>13.3f}")
    print(f"\nReport: {out}")
    return report


if __name__ == "__main__":
    main()
