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


# ESCO aliases that are also everyday English words. In free text ("it works", "access the API",
# "built from scratch") they are almost never the skill, so the app skips them there. They still
# match when GitHub reports them as a repository language or topic (see SourceDocument.signals).
# The evaluation baseline does not use this list (stopwords defaults to empty).
FREE_TEXT_STOPWORDS = frozenset({"it", "access", "scratch", "less", "swift", "salt", "chef", "puppet"})

# Aliases shorter than min_chars are skipped in free text: two-letter ESCO aliases such as "st" or
# "io" match abbreviations and stray fragments far more often than skills. These short names are the
# exception, and only in the spelling a skill is written with ("C", "R", "Go", "UI", "ML"), so the
# everyday words "go" and "c" in a sentence are not matched. lookup() is not affected.
SHORT_SKILLS: dict[str, frozenset[str]] = {
    "c": frozenset({"C"}),
    "r": frozenset({"R"}),
    "go": frozenset({"Go", "GO"}),
    "ui": frozenset({"UI"}),
    "ml": frozenset({"ML"}),
}


class DictionaryExtractor:
    def __init__(self, aliases: list[tuple[str, str]], max_len: int = 6, min_chars: int = 3,
                 stopwords: frozenset[str] = frozenset(),
                 short_skills: dict[str, frozenset[str]] = SHORT_SKILLS):
        self._index: dict[str, set[str]] = defaultdict(set)
        for alias, uri in aliases:
            key = normalise(alias)
            if key:
                self._index[key].add(uri)
        self.max_len = max_len
        self.min_chars = min_chars
        self.stopwords = stopwords
        self.short_skills = short_skills

    def lookup(self, phrase: str) -> list[str]:
        """Exact alias lookup, also for short names such as "R" or "C" (used for GitHub languages)."""
        return sorted(self._index.get(normalise(phrase), ()))

    def _matches_in_text(self, key: str, surface: str) -> bool:
        if key not in self._index or key in self.stopwords:
            return False
        if len(key) >= self.min_chars:
            return True
        return surface.rstrip(".") in self.short_skills.get(key, ())

    def extract(self, text: str) -> list[Candidate]:
        toks = [(m.group(0), m.start(), m.end()) for m in TOKEN.finditer(text)]
        out, i = [], 0
        while i < len(toks):
            for n in range(min(self.max_len, len(toks) - i), 0, -1):
                window = toks[i:i + n]
                key = " ".join(t[0].lower().rstrip(".") for t in window)
                if self._matches_in_text(key, " ".join(t[0] for t in window)):
                    start, end = window[0][1], window[-1][2]
                    end -= len(window[-1][0]) - len(window[-1][0].rstrip("."))  # "Python." -> "Python"
                    uris = sorted(self._index[key])
                    out.append(Candidate(text[start:end], start, end, uris, 1.0 if len(uris) == 1 else 0.5))
                    i += n
                    break
            else:
                i += 1
        return out
