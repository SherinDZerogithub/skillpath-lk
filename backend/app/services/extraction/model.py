"""DistilBERT span extractor + ESCO normalisation.

The model is trained by ml/train_distilbert.py and saved to settings.distilbert_model_dir. If the
model (or torch/transformers) is absent, the pipeline falls back to the dictionary baseline so the
app still works; the API reports which method produced each candidate.
"""
from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path

from .dictionary import Candidate, DictionaryExtractor

log = logging.getLogger("skillpath.extraction")


@lru_cache
def _load_pipeline(model_dir: str):
    try:
        from transformers import pipeline  # optional dependency: pip install -r ml/requirements.txt
    except ImportError:
        log.info("transformers not installed; using dictionary baseline")
        return None
    if not (Path(model_dir) / "config.json").exists():
        log.info("No trained model at %s; using dictionary baseline", model_dir)
        return None
    return pipeline("token-classification", model=model_dir, aggregation_strategy="simple")


class SkillExtractor:
    def __init__(self, dictionary: DictionaryExtractor, model_dir: Path, min_score: float = 0.5):
        self.dictionary = dictionary
        self.model_dir = model_dir
        self.min_score = min_score

    @property
    def method(self) -> str:
        return "distilbert" if _load_pipeline(str(self.model_dir)) else "dictionary"

    def extract(self, text: str) -> list[Candidate]:
        nlp = _load_pipeline(str(self.model_dir))
        if nlp is None:
            return self.dictionary.extract(text)
        found: dict[tuple[int, int], Candidate] = {}
        for ent in nlp(text):
            if ent["score"] < self.min_score:
                continue
            span = text[ent["start"]:ent["end"]]
            uris = self.dictionary.lookup(span)
            found[(ent["start"], ent["end"])] = Candidate(
                span, ent["start"], ent["end"], uris, float(ent["score"]), "distilbert"
            )
        # Dictionary hits the model missed are kept as lower-confidence suggestions (student confirms).
        for c in self.dictionary.extract(text):
            if not any(s <= c.start < e or s < c.end <= e for s, e in found):
                c.confidence *= 0.6
                found[(c.start, c.end)] = c
        return sorted(found.values(), key=lambda c: c.start)
