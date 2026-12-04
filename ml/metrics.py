"""Objective 1 evaluation metrics (no ML dependencies, so they can be unit-tested).

Report BOTH in Chapter 6, per source (github / linkedin / certificate):
  * span F1 (strict)  - predicted span boundaries must equal gold boundaries (SkillSpan-style, hard)
  * span F1 (lenient) - any character overlap counts
  * skill-set F1      - per document, compare the set of ESCO URIs found vs gold, micro-averaged.
                        This measures what the profile actually receives; agree with the supervisor
                        which one carries the F1 >= 0.80 target.
"""
from dataclasses import dataclass


@dataclass
class PRF:
    tp: int
    fp: int
    fn: int

    @property
    def precision(self) -> float:
        return self.tp / (self.tp + self.fp) if self.tp + self.fp else 0.0

    @property
    def recall(self) -> float:
        return self.tp / (self.tp + self.fn) if self.tp + self.fn else 0.0

    @property
    def f1(self) -> float:
        p, r = self.precision, self.recall
        return 2 * p * r / (p + r) if p + r else 0.0

    def as_dict(self) -> dict:
        return {"precision": round(self.precision, 4), "recall": round(self.recall, 4), "f1": round(self.f1, 4),
                "tp": self.tp, "fp": self.fp, "fn": self.fn}


def bio_to_spans(tags: list[str]) -> set[tuple[int, int]]:
    """Token-index spans [start, end) from BIO tags (I- without B- starts a new span)."""
    spans, start = set(), None
    for i, t in enumerate(tags + ["O"]):
        if t.startswith("B") or t == "O" or (t.startswith("I") and start is None):
            if start is not None:
                spans.add((start, i))
                start = None
            if t.startswith("B") or t.startswith("I"):
                start = i
    return spans


def span_prf(gold: list[set[tuple[int, int]]], pred: list[set[tuple[int, int]]], lenient: bool = False) -> PRF:
    tp = fp = fn = 0
    for g, p in zip(gold, pred, strict=True):
        if not lenient:
            tp += len(g & p)
            fp += len(p - g)
            fn += len(g - p)
            continue
        overlap = lambda a, b: a[0] < b[1] and b[0] < a[1]  # noqa: E731
        tp_p = sum(any(overlap(x, y) for y in g) for x in p)
        tp_g = sum(any(overlap(y, x) for x in p) for y in g)
        tp += tp_g
        fp += len(p) - tp_p
        fn += len(g) - tp_g
    return PRF(tp, fp, fn)


def skill_set_prf(gold: list[set[str]], pred: list[set[str]]) -> PRF:
    tp = fp = fn = 0
    for g, p in zip(gold, pred, strict=True):
        tp += len(g & p)
        fp += len(p - g)
        fn += len(g - p)
    return PRF(tp, fp, fn)
