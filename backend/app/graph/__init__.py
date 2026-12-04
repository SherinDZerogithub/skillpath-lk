from functools import lru_cache

from ..config import get_settings
from .store import GraphStore, MemoryGraphStore


@lru_cache
def get_graph() -> GraphStore:
    s = get_settings()
    if s.graph_backend == "memory":
        return MemoryGraphStore(s.reference_dir, s.curated_dir)
    from .neo4j_store import Neo4jGraphStore

    return Neo4jGraphStore(s.neo4j_uri, s.neo4j_user, s.neo4j_password)
