"""Runs eval_techwolf on a few real rows copied from the TechWolf dataset previews (CC BY 4.0)."""
import csv
import json

import eval_techwolf as ev

TECH = [  # sentence, span, sub_span, label  (skill-extraction-tech test.csv, rows 0-7: rows 0-2 are repeated in 3-5)
    ("django postgresql redis", "django", "", "LABEL NOT PRESENT"),
    ("django postgresql redis", "postgresql", "", "PostgreSQL"),
    ("django postgresql redis", "redis", "", "LABEL NOT PRESENT"),
    ("django postgresql redis", "django", "", "LABEL NOT PRESENT"),
    ("django postgresql redis", "postgresql", "", "PostgreSQL"),
    ("django postgresql redis", "redis", "", "LABEL NOT PRESENT"),
    ("As part of our tech team you will build software to help our customers combat food waste .",
     "build software", "", "computer engineering"),
    ("As part of our tech team you will build software to help our customers combat food waste .",
     "help our customers", "", "assist customers"),
]
TECHWOLF = [("* Food Safety", "food safety principles"), ("* Knife Skills", "handle knives ")]


def write(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def test_label_mapping_uses_project_esco():
    m = ev.LabelMapper(ev.ROOT / "data" / "reference" / "esco")
    assert m.map("PostgreSQL")[0] == "preferred"
    assert m.map("LABEL NOT PRESENT") == ("no_skill", None)
    assert m.map("handle knives ")[0] == "out_of_scope"   # not an ICT skill: outside the 853-skill subset


def test_report_on_preview_rows(tmp_path):
    write(tmp_path / "ext" / "techwolf-skill-extraction-tech" / "test.csv", ["sentence", "span", "sub_span", "label"], TECH)
    write(tmp_path / "ext" / "techwolf-skill-extraction-techwolf" / "test.csv", ["sentence", "label"], TECHWOLF)
    report = ev.main(["--external", str(tmp_path / "ext"), "--out", str(tmp_path / "out")])
    tech = report["sets"]["tech"]
    assert tech["rows_unique"] == 5                     # duplicates counted once
    assert tech["label_mapping"] == {"no_skill": 2, "preferred": 2, "alias": 1}  # v1.1.0 label renamed in v1.2.0
    # "postgresql" maps to PostgreSQL; the paraphrases "build software" / "help our customers" are not ESCO
    # aliases, which is exactly the gap the DistilBERT model has to close.
    assert tech["span_mapping"]["hit_at_k"] == round(1 / 3, 4)
    assert tech["skill_set_in_scope_gold"]["precision"] == 1.0
    assert tech["skill_set_in_scope_gold"]["recall"] == round(1 / 3, 4)
    tw = report["sets"]["techwolf"]
    assert tw["label_mapping"]["out_of_scope"] == 2 and tw["skill_set_in_scope_gold"]["tp"] == 0
    saved = json.loads((tmp_path / "out" / "techwolf_baseline_test.json").read_text(encoding="utf-8"))
    assert saved["data"].startswith("job ads")
