"""Baseline extractor: longest-match ESCO alias lookup.

Used (a) as the comparison baseline for DistilBERT in the evaluation chapter, (b) to pre-label
annotation documents, and (c) as the ESCO normaliser for spans the DistilBERT model finds.
"""
import re
from collections import defaultdict
from dataclasses import dataclass

TOKEN = re.compile(r"[a-z0-9][a-z0-9+#.\-]*", re.I)


def normalise(text: str) -> str:
    return " ".join(t.lower().rstrip(".") for t in TOKEN.findall(text))


@dataclass
class Candidate:
    text: str
    start: int
    end: int
    skill_uris: list[str]   # >1 means ambiguous: the student must choose
    confidence: float
    method: str = "dictionary"


class DictionaryExtractor:
    def __init__(self, aliases: list[tuple[str, str]], max_len: int = 6, min_chars: int = 2):
        self._index: dict[str, set[str]] = defaultdict(set)
        for alias, uri in aliases:
            key = normalise(alias)
            if len(key) >= min_chars:
                self._index[key].add(uri)
        self.max_len = max_len

    def lookup(self, phrase: str) -> list[str]:
        return sorted(self._index.get(normalise(phrase), ()))

    def extract(self, text: str) -> list[Candidate]:
        toks = [(m.group(0), m.start(), m.end()) for m in TOKEN.finditer(text)]
        out, i = [], 0
        while i < len(toks):
            for n in range(min(self.max_len, len(toks) - i), 0, -1):
                window = toks[i:i + n]
                key = " ".join(t[0].lower().rstrip(".") for t in window)
                if key in self._index:
                    start, end = window[0][1], window[-1][2]
                    uris = sorted(self._index[key])
                    out.append(Candidate(text[start:end], start, end, uris, 1.0 if len(uris) == 1 else 0.5))
                    i += n
                    break
            else:
                i += 1
        return out
