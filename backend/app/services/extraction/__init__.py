from functools import lru_cache

from ...config import get_settings
from ...graph import get_graph
from .dictionary import FREE_TEXT_STOPWORDS, Candidate, DictionaryExtractor
from .model import SkillExtractor


@lru_cache
def get_extractor() -> SkillExtractor:
    return SkillExtractor(DictionaryExtractor(get_graph().aliases(), stopwords=FREE_TEXT_STOPWORDS), get_settings().distilbert_model_dir)


__all__ = ["Candidate", "DictionaryExtractor", "SkillExtractor", "get_extractor"]
