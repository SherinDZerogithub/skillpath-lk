import { KeyboardEvent, ReactNode, useRef, useState } from "react";
import type { Skill } from "../api";
import SuggestResource from "./SuggestResource";
import { EvidenceBadge, Icon, SKILL_GROUPS, SkillsInfo, groupOf } from "../ui";

export type Gap = { essential_coverage: number; have_essential: Skill[]; missing_essential: Skill[]; have_optional: Skill[]; missing_optional: Skill[] };
export type Salary = { experience_level: string; observations: number; real_observations: number; demo_observations: number;
  median_min_lkr: number | null; median_max_lkr: number | null; sources: string[]; sufficient: boolean; includes_demo: boolean;
  latest_observation: string | null; period: string; gross_or_net: string };
export type Benchmark = { reference_year: number; figures: { benchmark_id: string; kind: string; label: string; mean_lkr: number; source_table: string; source_page: string }[];
  source_name: string; source_url: string; note: string };
type Rated = { name: string; importance: number };
export type Onet = { soc_code: string; title: string; description: string; job_zone: number | null; job_zone_name: string | null;
  job_zone_education: string | null; tasks: string[]; in_demand_technologies: string[]; sample_titles: string[];
  top_skills: Rated[]; top_knowledge: Rated[]; related_titles: string[]; mapping_note: string; attribution: string };
export type RoadmapStep = { uri: string; label: string; resources: { title: string; url: string }[] }[];
/** undefined = still loading, null = nothing to show (or it failed). */
export type Loadable<T> = T | null | undefined;

const lkr = (n: number | null) => (n == null ? "–" : "Rs. " + Math.round(n).toLocaleString("en-LK"));
export const PanelLoading = ({ label }: { label: string }) => <div role="status" aria-label={label} className="h-56 animate-pulse rounded-2xl bg-ink/5" />;
const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-2xl bg-paper p-5 text-ink/65">{children}</p>;

/* ---------------------------------------------------------------- tabs */

export type TabId = "job" | "pay" | "skills" | "start";
const TABS = [
  { id: "job", label: "The job", icon: "careers" }, { id: "pay", label: "Pay", icon: "trophy" },
  { id: "skills", label: "Skills", icon: "skills" }, { id: "start", label: "Start here", icon: "flag" },
] as const;

export function DetailTabs({ tab, onTab, children }: { tab: TabId; onTab: (tab: TabId) => void; children: ReactNode }) {
  const refs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  function onKeyDown(e: KeyboardEvent) {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === "ArrowRight" ? (at + 1) % TABS.length : e.key === "ArrowLeft" ? (at + TABS.length - 1) % TABS.length
      : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(TABS[to].id);
    refs.current[TABS[to].id]?.focus();
  }
  return (
    <section className="card mt-5 p-0">
      <div role="tablist" aria-label="About this career" onKeyDown={onKeyDown} className="grid grid-cols-4 border-b border-ink/8 px-1 sm:flex sm:gap-2 sm:px-6">
        {TABS.map((t) => (
          <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} type="button" role="tab" id={`career-tab-${t.id}`} aria-controls="career-panel"
                  aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => onTab(t.id)}
                  className={`-mb-px flex flex-col items-center justify-center gap-1 border-b-3 px-1 py-3 text-xs font-semibold whitespace-nowrap transition sm:flex-row sm:gap-2 sm:px-4 sm:py-4 sm:text-base
                              ${tab === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-ink/60 hover:text-ink"}`}>
            <Icon name={t.icon} className="h-5 w-5" />{t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="career-panel" aria-labelledby={`career-tab-${tab}`} className="min-h-80 p-5 sm:p-8">{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- the job */

export function JobPanel({ onet }: { onet: Loadable<Onet> }) {
  const [at, setAt] = useState(0);
  const [allTech, setAllTech] = useState(false);
  if (onet === undefined) return <PanelLoading label="Loading job details" />;
  if (!onet) return <Empty>We don't have a list of everyday tasks for this career yet.</Empty>;
  const tasks = onet.tasks, total = tasks.length;
  const tech = allTech ? onet.in_demand_technologies : onet.in_demand_technologies.slice(0, 8);
  const hidden = onet.in_demand_technologies.length - tech.length;
  const facts = [
    { name: "Job titles you'll see", text: onet.sample_titles.join(", ") },
    { name: "Preparation", text: [onet.job_zone_name?.replace(/^Job Zone [^:]+: /, ""), onet.job_zone_education].filter(Boolean).join(". ") },
    { name: "Most important skills", text: onet.top_skills.map((r) => r.name).join(", ") },
    { name: "Knowledge", text: onet.top_knowledge.map((r) => r.name).join(", ") },
  ].filter((f) => f.text);
  return (
    <div>
      <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
        {total > 0 && <div>
          <h3 className="font-display text-lg font-bold">Things you'd do at work</h3>
          <div className="mt-3 flex min-h-60 flex-col justify-between rounded-3xl bg-brand-50 p-6">
            <div aria-live="polite"><p key={at} className="animate-page font-display text-xl leading-snug font-bold text-balance sm:text-2xl">{tasks[at]}</p></div>
            <div className="mt-6 flex items-center gap-3">
              <button type="button" aria-label="Previous task" onClick={() => setAt((at + total - 1) % total)} className="grid h-11 w-11 place-items-center rounded-full bg-white text-brand-700 transition hover:bg-brand-100"><Icon name="chevron" className="h-5 w-5 rotate-180" /></button>
              <button type="button" aria-label="Next task" onClick={() => setAt((at + 1) % total)} className="grid h-11 w-11 place-items-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700"><Icon name="chevron" className="h-5 w-5" /></button>
              <span className="text-sm font-medium text-ink/65">{at + 1} of {total}</span>
            </div>
          </div>
        </div>}
        {tech.length > 0 && <div>
          <h3 className="font-display text-lg font-bold">Tools employers ask for</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {tech.map((t) => <span key={t} className="rounded-full bg-paper px-3.5 py-1.5 text-sm font-medium">{t}</span>)}
            {(hidden > 0 || allTech) && <button type="button" aria-expanded={allTech} onClick={() => setAllTech(!allTech)} className="rounded-full px-3 py-1.5 text-sm font-semibold text-brand-700 hover:underline">{allTech ? "Show fewer" : `Show ${hidden} more`}</button>}
          </div>
        </div>}
      </div>
      {facts.length > 0 && <details className="group mt-6 rounded-2xl border border-ink/10">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold"><span className="flex-1">Titles, study and background</span><Icon name="chevron" className="h-4 w-4 text-ink/50 transition group-open:rotate-90" /></summary>
        <dl className="grid gap-4 px-4 pb-4 text-sm sm:grid-cols-2">{facts.map((f) => <div key={f.name}><dt className="font-semibold">{f.name}</dt><dd className="mt-0.5 text-ink/70">{f.text}</dd></div>)}</dl>
      </details>}
      <p className="mt-4 max-w-3xl text-[11px] leading-snug text-ink/60">From the O*NET occupation "{onet.title}". {onet.mapping_note} {onet.attribution}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- pay */

const LEVEL_ORDER: Record<string, number> = { entry: 0, mid: 1, senior: 2 };
const LEVEL_NAMES: Record<string, string> = { entry: "Entry level", mid: "Mid level", senior: "Senior" };
const levelName = (level: string) => LEVEL_NAMES[level] ?? level;

/** Official averages for the whole sector or occupation group. Kept apart from job pay, which needs CGU-approved evidence. */
function BenchmarkCard({ benchmark }: { benchmark: Benchmark }) {
  const top = Math.max(...benchmark.figures.map((f) => f.mean_lkr));
  return (
    <section aria-labelledby="benchmark-title" className="mt-6 rounded-2xl border border-ink/10 p-5">
      <h3 id="benchmark-title" className="font-display text-lg font-bold">Official averages, {benchmark.reference_year}</h3>
      <p className="mt-1 text-sm text-ink/65">Average monthly pay before deductions, in Sri Lanka</p>
      <ul className="mt-4 space-y-3">{benchmark.figures.map((f) => (
        <li key={f.benchmark_id}>
          <span className="flex flex-wrap justify-between gap-x-4 text-sm"><span className="text-ink/70">{f.label}</span><b className="font-semibold">{lkr(f.mean_lkr)}</b></span>
          <span aria-hidden className="mt-1 block h-2 rounded-full bg-ink/5"><span className="block h-full rounded-full bg-brand-200" style={{ width: `${f.mean_lkr / top * 100}%` }} /></span>
        </li>))}
      </ul>
      <p className="mt-4 text-sm text-ink/65">{benchmark.note}</p>
      <p className="mt-2 text-xs text-ink/60">Source: <a className="font-semibold text-brand-700 underline" href={benchmark.source_url} target="_blank" rel="noreferrer">{benchmark.source_name}</a> ({[...new Set(benchmark.figures.map((f) => `${f.source_table}, page ${f.source_page}`))].join("; ")}).</p>
    </section>
  );
}

export function PayPanel({ benchmark, ...job }: { salary: Salary[] | null; failed: boolean; sharedMax: number | null; benchmark: Benchmark | null }) {
  return <div><JobPay {...job} />{benchmark && <BenchmarkCard benchmark={benchmark} />}</div>;
}

function JobPay({ salary, failed, sharedMax }: { salary: Salary[] | null; failed: boolean; sharedMax: number | null }) {
  const [level, setLevel] = useState<string | null>(null);
  if (failed) return <Empty>Salary data couldn't be loaded.</Empty>;
  if (!salary) return <PanelLoading label="Loading salary data" />;
  const rows = salary.filter((s) => s.sufficient && (s.median_min_lkr != null || s.median_max_lkr != null))
    .sort((a, b) => (LEVEL_ORDER[a.experience_level] ?? 3) - (LEVEL_ORDER[b.experience_level] ?? 3) || a.experience_level.localeCompare(b.experience_level));
  if (!rows.length) return <Empty>Not enough verified salary evidence for this role yet.</Empty>;

  const on = rows.find((r) => r.experience_level === level) ?? rows[0];
  // The scale is shared by every career, so bars can be compared when switching between them.
  const top = sharedMax && sharedMax > 0 ? sharedMax : Math.max(...rows.flatMap((r) => [r.median_min_lkr ?? 0, r.median_max_lkr ?? 0]));
  const step = top > 500_000 ? 100_000 : 50_000;
  const hi = Math.ceil(top / step) * step;
  const pos = (n: number) => Math.max(0, Math.min(100, n / hi * 100));
  const { median_min_lkr: a, median_max_lkr: b } = on;
  const range = a == null ? `Up to ${lkr(b)}` : b == null ? `From ${lkr(a)}` : `${lkr(a)} – ${lkr(b)}`;
  const period = on.period === "month" ? "a month" : on.period === "year" ? "a year" : "mixed periods";
  const pay = on.gross_or_net === "net" ? "take-home" : on.gross_or_net;
  const count = on.includes_demo ? on.observations : on.real_observations;
  const latest = on.latest_observation ? new Date(`${on.latest_observation}T00:00:00`) : null;
  const staleBoundary = new Date();
  staleBoundary.setMonth(staleBoundary.getMonth() - 18);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-bold">Typical salary in Sri Lanka</h3>
        {on.includes_demo ? <span className="chip bg-sun-100 text-sun-700">Demo figures, not real</span>
          : <span className="chip bg-leaf-50 text-leaf-700"><Icon name="check" className="h-3.5 w-3.5" />Verified by the CGU</span>}
      </div>
      <p className="mt-4" aria-live="polite">
        <span className="block font-display text-3xl font-bold tracking-tight sm:text-5xl">{range}</span>
        <span className="mt-1 block text-ink/65">{levelName(on.experience_level)}, {period}, {pay}</span>
      </p>
      <div className="mt-6 space-y-2" role="group" aria-label="Choose an experience level">
        {rows.map((r) => {
          const low = r.median_min_lkr ?? r.median_max_lkr!, high = r.median_max_lkr ?? low, active = r === on;
          return (
            <button key={r.experience_level} type="button" aria-pressed={active} onClick={() => setLevel(r.experience_level)}
                    className={`grid w-full grid-cols-[84px_minmax(0,1fr)] items-center gap-3 rounded-2xl p-2.5 text-left transition sm:grid-cols-[110px_minmax(0,1fr)] ${active ? "bg-brand-50" : "hover:bg-paper"}`}>
              <span className={`text-sm font-semibold ${active ? "text-brand-800" : "text-ink/70"}`}>{levelName(r.experience_level)}</span>
              <span className="relative h-9 rounded-full bg-ink/5" aria-hidden>
                <span className={`absolute inset-y-1.5 rounded-full transition-all duration-500 ${active ? "bg-brand-600" : "bg-brand-200"}`} style={{ left: `${Math.min(pos(low), 97)}%`, width: `${Math.max(pos(high) - pos(low), 3)}%` }} />
              </span>
            </button>
          );
        })}
        <div aria-hidden className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 px-2.5 text-[11px] text-ink/60 sm:grid-cols-[110px_minmax(0,1fr)]">
          <span /><span className="flex justify-between">{[0, 1, 2, 3, 4].map((i) => { const v = hi * i / 4; return <span key={i}>{v === 0 ? "0" : v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${Math.round(v / 1000)}k`}</span>; })}</span>
        </div>
      </div>
      <p className="mt-4 text-sm text-ink/65">
        Median of {count} source{count === 1 ? "" : "s"}{on.includes_demo ? ", including demo figures" : ""}.{latest && ` Latest from ${new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(latest)}${latest < staleBoundary ? ", so it may be out of date" : ""}.`} Real offers can be lower or higher.
      </p>
      <details className="mt-2 text-sm text-ink/65">
        <summary className="w-fit cursor-pointer font-semibold text-brand-700">How this is worked out</summary>
        <p className="mt-2 max-w-2xl">We take the middle value of the lowest and highest salaries in each advert or survey. If 3 adverts offer 80k–120k, 90k–140k and 100k–150k, the typical range is 90k–140k.</p>
        <ul className="mt-2 space-y-1">{rows.map((r) => <li key={r.experience_level}><b className="font-semibold text-ink/80">{levelName(r.experience_level)} sources:</b> {r.sources.length ? r.sources.join(", ") : "no source names recorded"}</li>)}</ul>
      </details>
    </div>
  );
}

/* ---------------------------------------------------------------- skills */

/** Skills sorted into groups. One small square per skill, so each group fills up as the student learns. */
export function SkillsPanel({ gap, evidenceBySkill, onOpen }: { gap: Gap; evidenceBySkill: Map<string, string[]>; onOpen: (uri?: string) => void }) {
  const [kind, setKind] = useState<"core" | "extra">("core");
  const [picked, setPicked] = useState<string | null>(null);
  const have = kind === "core" ? gap.have_essential : gap.have_optional;
  const missing = kind === "core" ? gap.missing_essential : gap.missing_optional;
  const skills = [...have.map((s) => ({ ...s, owned: true })), ...missing.map((s) => ({ ...s, owned: false }))];
  const groups = SKILL_GROUPS.map((g) => ({ ...g, skills: skills.filter((s) => groupOf(s.label).id === g.id) }))
    .filter((g) => g.skills.length).sort((a, b) => b.skills.length - a.skills.length);
  const on = groups.find((g) => g.id === picked) ?? groups[0];
  const extras = gap.have_optional.length + gap.missing_optional.length;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2" role="group" aria-label="Which skills to show">
          <button type="button" className="pill" aria-pressed={kind === "core"} onClick={() => setKind("core")}>Core skills</button>
          {extras > 0 && <button type="button" className="pill" aria-pressed={kind === "extra"} onClick={() => setKind("extra")}>Nice to have</button>}
          <SkillsInfo />
        </div>
        <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => onOpen()}>Open as a map</button>
      </div>
      {!on ? <div className="mt-5"><Empty>No skills are listed here yet.</Empty></div> : <>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-3" role="group" aria-label="Skill groups">
          {groups.map((g) => {
            const owned = g.skills.filter((s) => s.owned).length, active = g.id === on.id;
            return (
              <button key={g.id} type="button" aria-pressed={active} onClick={() => setPicked(g.id)}
                      className={`flex flex-col rounded-2xl border-2 p-3.5 text-left transition sm:p-4 ${active ? "border-brand-600 bg-brand-50" : "border-ink/8 bg-white hover:border-ink/25"}`}>
                <span className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className={`grid h-8 w-8 place-items-center rounded-lg ${g.tint}`}><Icon name={g.icon} className="h-4 w-4" /></span>
                  <span className="font-semibold">{g.name}</span>
                  <span className="text-sm text-ink/65 sm:ml-auto">{owned} of {g.skills.length}</span>
                </span>
                <span className="mt-3 flex flex-wrap gap-1" aria-hidden>{g.skills.map((s) => <span key={s.uri} className={`h-2.5 w-2.5 rounded-[3px] ${s.owned ? "bg-leaf-500" : "bg-ink/12"}`} />)}</span>
              </button>
            );
          })}
        </div>
        <div key={kind + on.id} className="mt-6 animate-page">
          <h3 className="font-display text-lg font-bold">{on.name}</h3>
          {kind === "core" && <p className="text-sm text-ink/65">Tap a skill to see it on your skill map.</p>}
          <ul className="mt-3 flex flex-wrap gap-2">
            {on.skills.map((s) => {
              const look = `inline-flex min-h-9 items-center gap-1.5 rounded-full border-2 px-3.5 py-1 text-left text-sm font-medium ${s.owned ? "border-leaf-100 bg-leaf-100 text-leaf-800" : "border-dashed border-ink/20 text-ink/80"}`;
              const body = <>{s.owned && <Icon name="check" className="h-4 w-4 shrink-0" />}{s.label}<span className="sr-only">{s.owned ? ", you have this" : ", not yet"}</span><EvidenceBadge sources={evidenceBySkill.get(s.uri) ?? []} iconOnly /></>;
              return <li key={s.uri}>{kind === "core" ? <button type="button" onClick={() => onOpen(s.uri)} className={`${look} transition hover:border-brand-500`}>{body}</button> : <span className={look}>{body}</span>}</li>;
            })}
          </ul>
        </div>
        <p className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink/65">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-leaf-500" />You have it</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border-2 border-dashed border-ink/30" />Not yet</span>
          <span className="inline-flex items-center gap-1.5"><EvidenceBadge sources={["github"]} iconOnly />Backed by GitHub, LinkedIn or a certificate</span>
        </p>
      </>}
    </div>
  );
}

/* ---------------------------------------------------------------- start here */

export function StartPanel({ next, complete, onRoadmap }: { next: Loadable<RoadmapStep>; complete: boolean; onRoadmap: () => void }) {
  if (complete) return <Empty>You have every core skill for this career. Projects and experience are the next step.</Empty>;
  if (next === undefined) return <PanelLoading label="Loading your first skills" />;
  if (!next?.length) return <Empty>We couldn't work out your first skills. <button type="button" className="font-semibold text-brand-700 underline" onClick={onRoadmap}>Open the full roadmap</button></Empty>;
  return (
    <div>
      <h3 className="font-display text-lg font-bold">Learn these first</h3>
      <ol className="mt-5 grid gap-7 md:grid-cols-3 md:gap-5">
        {next.map((s, i) => {
          const g = groupOf(s.label), r = s.resources[0];
          return (
            <li key={s.uri} className="relative pl-16 md:pt-16 md:pl-0">
              {i < next.length - 1 && <span aria-hidden className="absolute top-14 -bottom-5 left-[22px] border-l-4 border-dotted border-brand-300 md:top-[22px] md:-right-3 md:bottom-auto md:left-14 md:border-t-4 md:border-l-0" />}
              <span className={`absolute top-0 left-0 grid h-12 w-12 place-items-center rounded-full ${i === 0 ? "bg-sun-400 text-ink" : g.tint}`}><Icon name={g.icon} /></span>
              <p className="text-sm text-ink/65">{i === 0 ? "First up" : "Then"}</p>
              <p className="font-display text-lg leading-snug font-bold first-letter:uppercase">{s.label}</p>
              {r ? <a href={r.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"><Icon name="external" className="h-4 w-4 shrink-0" /><span className="truncate">{r.title}</span></a>
                : <SuggestResource skillUri={s.uri} label={s.label} />}
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn mt-8" onClick={onRoadmap}>See the full roadmap</button>
    </div>
  );
}
