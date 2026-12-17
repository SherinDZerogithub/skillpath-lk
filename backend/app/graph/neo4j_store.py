"""Neo4j implementation of GraphStore.

Graph model (created by scripts/load_reference_data.py):
  (:Skill {uri, label, skillType, description})
  (:Occupation {uri, label, iscoGroup, isTarget, displayName})
  (:Occupation)-[:REQUIRES {type: 'essential'|'optional'}]->(:Skill)
  (:Skill)-[:ALIAS_OF]-  -> stored as (:Alias {text})-[:ALIAS_OF]->(:Skill)
  (:Skill)-[:PREREQUISITE_OF {scope}]->(:Skill)   only CGU-approved edges, pushed from PostgreSQL
  (:Occupation)-[:RELATED_ONET {socCode}]->(:OnetOccupation)  only reviewed mappings
"""
from __future__ import annotations

from neo4j import GraphDatabase

from .store import Occupation, Requirements, Skill


def _skill(n) -> Skill:
    return Skill(n["uri"], n["label"], n.get("skillType", "") or "", n.get("description", "") or "")


def _occ(n) -> Occupation:
    return Occupation(n["uri"], n["label"], n.get("iscoGroup", "") or "", bool(n.get("isTarget")),
                      n.get("displayName") or n["label"])


class Neo4jGraphStore:
    def __init__(self, uri: str, user: str, password: str):
        self._driver = GraphDatabase.driver(uri, auth=(user, password))

    def close(self) -> None:
        self._driver.close()

    def _run(self, query: str, **params):
        records, _, _ = self._driver.execute_query(query, params, database_="neo4j")
        return records

    def stats(self) -> dict[str, int]:
        queries = {
            "skills": "MATCH (s:Skill) RETURN count(s) AS n",
            "occupations": "MATCH (o:Occupation) RETURN count(o) AS n",
            "target_careers": "MATCH (o:Occupation {isTarget: true}) RETURN count(o) AS n",
            "occupation_skill_edges": "MATCH (:Occupation)-[r:REQUIRES]->(:Skill) RETURN count(r) AS n",
            "approved_prerequisite_edges": "MATCH (:Skill)-[p:PREREQUISITE_OF]->(:Skill) RETURN count(p) AS n",
        }
        return {k: self._run(q)[0]["n"] for k, q in queries.items()}

    def occupations(self, targets_only: bool = False) -> list[Occupation]:
        q = "MATCH (o:Occupation) WHERE $all OR o.isTarget RETURN o ORDER BY o.isTarget DESC, toLower(o.displayName)"
        return [_occ(r["o"]) for r in self._run(q, all=not targets_only)]

    def occupation(self, uri: str) -> Occupation | None:
        r = self._run("MATCH (o:Occupation {uri: $uri}) RETURN o", uri=uri)
        return _occ(r[0]["o"]) if r else None

    def skill(self, uri: str) -> Skill | None:
        r = self._run("MATCH (s:Skill {uri: $uri}) RETURN s", uri=uri)
        return _skill(r[0]["s"]) if r else None

    def skills(self, uris: set[str]) -> dict[str, Skill]:
        r = self._run("MATCH (s:Skill) WHERE s.uri IN $uris RETURN s", uris=list(uris))
        return {x["s"]["uri"]: _skill(x["s"]) for x in r}

    def search_skills(self, query: str, limit: int = 20) -> list[Skill]:
        q = query.strip().lower()
        if not q:
            return []
        r = self._run(
            """MATCH (s:Skill) WHERE toLower(s.label) CONTAINS $q
               RETURN s ORDER BY NOT toLower(s.label) STARTS WITH $q, size(s.label) LIMIT $limit""",
            q=q, limit=limit,
        )
        return [_skill(x["s"]) for x in r]

    def requirements(self, occupation_uri: str) -> Requirements:
        r = self._run(
            "MATCH (:Occupation {uri: $uri})-[r:REQUIRES]->(s:Skill) RETURN s.uri AS uri, r.type AS type",
            uri=occupation_uri,
        )
        req = Requirements()
        for x in r:
            (req.essential if x["type"] == "essential" else req.optional).add(x["uri"])
        req.optional -= req.essential
        return req

    def prerequisite_edges(self, occupation_uri: str | None) -> list[tuple[str, str]]:
        r = self._run(
            """MATCH (a:Skill)-[p:PREREQUISITE_OF]->(b:Skill)
               WHERE p.scope = 'global' OR p.scope = $occ
               RETURN DISTINCT a.uri AS a, b.uri AS b""",
            occ=occupation_uri or "",
        )
        return sorted((x["a"], x["b"]) for x in r)

    def aliases(self) -> list[tuple[str, str]]:
        r = self._run("MATCH (a:Alias)-[:ALIAS_OF]->(s:Skill) RETURN a.text AS alias, s.uri AS uri")
        return [(x["alias"], x["uri"]) for x in r]

    def replace_prerequisites(self, edges: list[tuple[str, str, str]]) -> None:
        self._run("MATCH (:Skill)-[p:PREREQUISITE_OF]->(:Skill) DELETE p")
        if edges:
            self._run(
                """UNWIND $edges AS e
                   MATCH (a:Skill {uri: e[0]})
                   MATCH (b:Skill {uri: e[1]})
                   MERGE (a)-[:PREREQUISITE_OF {scope: e[2]}]->(b)""",
                edges=[list(e) for e in edges],
            )
