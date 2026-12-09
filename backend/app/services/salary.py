"""Objective 3: LKR salary summaries from CGU-approved observations only.

CSSI (Country-Based Salary Sequence Integration) is behind settings.enable_cssi because the
methodology (Ch. 3, 3.6.3) keeps it optional pending supervisor approval and documented assumptions.
Implement `cssi_adjust` once the formula and its source data (e.g. World Bank PPP) are approved.
"""
from dataclasses import dataclass
from datetime import date
from statistics import median


@dataclass
class SalarySummary:
    occupation_uri: str
    experience_level: str
    observations: int
    median_min_lkr: float | None
    median_max_lkr: float | None
    sources: list[str]
    sufficient: bool  # False -> show "not enough verified evidence" instead of a number
    includes_demo: bool = False  # True -> UI must label the figure as demo data
    real_observations: int = 0
    demo_observations: int = 0
    latest_observation: date | None = None
    period: str = "mixed"
    gross_or_net: str = "mixed"


MIN_OBSERVATIONS = 3


def summarise(rows) -> list[SalarySummary]:
    groups: dict[tuple[str, str], list] = {}
    for r in rows:
        groups.setdefault((r.occupation_uri, r.experience_level), []).append(r)
    out = []
    for (occ, level), items in sorted(groups.items()):
        demo_count = sum(bool(getattr(i, "is_demo", False)) for i in items)
        real_count = len(items) - demo_count
        periods = {i.period for i in items}
        gross_or_net_values = {i.gross_or_net for i in items}
        dates = [i.observation_date for i in items if i.observation_date is not None]
        mins = [float(i.min_lkr) for i in items if i.min_lkr is not None]
        maxs = [float(i.max_lkr) for i in items if i.max_lkr is not None]
        out.append(SalarySummary(
            occ, level, len(items),
            median(mins) if mins else None, median(maxs) if maxs else None,
            sorted({i.source_name for i in items}),
            real_count >= MIN_OBSERVATIONS or (demo_count == len(items) and len(items) >= MIN_OBSERVATIONS),
            demo_count > 0, real_count, demo_count, max(dates) if dates else None,
            next(iter(periods)) if len(periods) == 1 else "mixed",
            next(iter(gross_or_net_values)) if len(gross_or_net_values) == 1 else "mixed",
        ))
    return out


def cssi_adjust(*_args, **_kwargs):
    raise NotImplementedError("CSSI is disabled until the supervisor approves its formula and data sources")
