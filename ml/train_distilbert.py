"""Fine-tune DistilBERT for skill-span extraction (BIO token classification).

Stage A (now):   train on SkillSpan TECH job ads  -> baseline model, job-ad scores only.
Stage B (later): continue on consented student annotations (data/curated/student_annotations.jsonl,
                 produced by convert_annotations.py) -> the model that Objective 1 is judged on.

    pip install -r ml/requirements.txt
    python ml/train_distilbert.py --stage A
    python ml/train_distilbert.py --stage B --init ml/models/distilbert-skill-ner

A CPU works for Stage A (~1-2 h); Google Colab's free GPU takes minutes.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from datasets import Dataset
from transformers import (
    AutoModelForTokenClassification, AutoTokenizer, DataCollatorForTokenClassification, Trainer, TrainingArguments,
)

from metrics import bio_to_spans, span_prf

ROOT = Path(__file__).resolve().parents[1]
LABELS = ["O", "B-SKILL", "I-SKILL"]
STUDENT_JSONL = ROOT / "data" / "curated" / "student_annotations.jsonl"  # --student-jsonl overrides (e.g. demo data)
L2I = {l: i for i, l in enumerate(LABELS)}


def merge_tags(skill: list[str], knowledge: list[str]) -> list[str]:
    """SkillSpan has separate skill and knowledge layers; ESCO treats both as skills."""
    out = []
    for s, k in zip(skill, knowledge):
        t = s if s != "O" else k
        out.append("O" if t == "O" else f"{t[0]}-SKILL")
    return out


def load_jsonl(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        tags = r["tags"] if "tags" in r else merge_tags(r["tags_skill"], r["tags_knowledge"])
        rows.append({"tokens": r["tokens"], "tags": [L2I[t] for t in tags], "source": r.get("source", "tech")})
    return rows


def splits(stage: str) -> dict[str, list[dict]]:
    if stage == "A":
        nlp = ROOT / "data" / "reference" / "nlp"
        return {s: load_jsonl(nlp / f"skillspan_tech_{s}.jsonl") for s in ("train", "dev", "test")}
    rows = load_jsonl(Path(STUDENT_JSONL))
    return {s: [r for r in rows if r.get("split", s) == s] for s in ("train", "dev", "test")}


def tokenize(tok, rows):
    enc = tok([r["tokens"] for r in rows], is_split_into_words=True, truncation=True, max_length=256)
    labels = []
    for i, r in enumerate(rows):
        prev, lab = None, []
        for w in enc.word_ids(i):
            lab.append(-100 if w is None or w == prev else r["tags"][w])
            prev = w
        labels.append(lab)
    enc["labels"] = labels
    return Dataset.from_dict(dict(enc))


def compute_metrics(eval_pred):
    logits, labels = eval_pred
    preds = logits.argmax(-1)
    gold_spans, pred_spans = [], []
    for p, l in zip(preds, labels):
        keep = l != -100
        gold_spans.append(bio_to_spans([LABELS[x] for x in l[keep]]))
        pred_spans.append(bio_to_spans([LABELS[x] for x in p[keep]]))
    strict = span_prf(gold_spans, pred_spans)
    lenient = span_prf(gold_spans, pred_spans, lenient=True)
    return {"precision": strict.precision, "recall": strict.recall, "f1": strict.f1, "f1_lenient": lenient.f1}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", choices=["A", "B"], default="A")
    ap.add_argument("--init", default="distilbert-base-uncased")
    ap.add_argument("--out", default=str(ROOT / "ml" / "models" / "distilbert-skill-ner"))
    ap.add_argument("--epochs", type=float, default=4)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--student-jsonl", default=str(STUDENT_JSONL))
    a = ap.parse_args()
    globals()["STUDENT_JSONL"] = a.student_jsonl

    data = splits(a.stage)
    tok = AutoTokenizer.from_pretrained(a.init)
    model = AutoModelForTokenClassification.from_pretrained(
        a.init, num_labels=len(LABELS), id2label=dict(enumerate(LABELS)), label2id=L2I)
    ds = {k: tokenize(tok, v) for k, v in data.items()}
    args = TrainingArguments(
        output_dir=a.out + "-runs", eval_strategy="epoch", save_strategy="epoch", learning_rate=5e-5,
        per_device_train_batch_size=16, per_device_eval_batch_size=32, num_train_epochs=a.epochs,
        weight_decay=0.01, load_best_model_at_end=True, metric_for_best_model="f1", seed=a.seed, report_to=[],
    )
    trainer = Trainer(model=model, args=args, train_dataset=ds["train"], eval_dataset=ds["dev"],
                      data_collator=DataCollatorForTokenClassification(tok), compute_metrics=compute_metrics)
    trainer.train()
    test = trainer.evaluate(ds["test"], metric_key_prefix="test")  # touch the test split ONCE, at the end
    trainer.save_model(a.out)
    tok.save_pretrained(a.out)
    report = {"stage": a.stage, "init": a.init, "seed": a.seed, "sizes": {k: len(v) for k, v in data.items()},
              "dev": trainer.evaluate(), "test": test}
    Path(a.out, "eval_report.json").write_text(json.dumps(report, indent=2, default=float))
    print(json.dumps(report, indent=2, default=float))


if __name__ == "__main__":
    np.random.seed(0)
    main()
