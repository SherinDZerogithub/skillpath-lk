import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs, Skill } from "../api";
import SuggestResource from "../components/SuggestResource";
import { CAREER_INFO, Confetti, EVIDENCE_SOURCES, EvidenceBadge, Icon, LoadError, PageHeader, Ring, SkillsInfo, groupOf, useMediaQuery, useToast } from "../ui";

type Row = { occupation_uri: string; display_name: string; essential_coverage: number; missing_essential: number };
type ProfileSkill = { skill_uri: string; source: string; origin?: string };
type Profile = { target_occupation_uri: string | null; skills: ProfileSkill[] };
type Gap = { essential_coverage: number; have_essential: Skill[]; missing_essential: Skill[]; missing_optional: Skill[] };
type Salary = { experience_level: string; observations: number; real_observations: number; demo_observations: number;
  median_min_lkr: number | null; median_max_lkr: number | null; sources: string[]; sufficient: boolean; includes_demo: boolean;
  latest_observation: string | null; period: string; gross_or_net: string };
type Rated = { name: string; importance: number };
type Onet = { soc_code: string; title: string; description: string; job_zone: number | null; job_zone_name: string | null;
  job_zone_education: string | null; tasks: string[]; in_demand_technologies: string[]; sample_titles: string[];
  top_skills: Rated[]; top_knowledge: Rated[]; related_titles: string[]; mapping_note: string; attribution: string };
type RoadmapStep = { uri: string; label: string; resources: { title: string; url: string }[] }[];

const lkr = (n: number | null) => (n == null ? "–" : "Rs. " + Math.round(n).toLocaleString("en-LK"));

export default function Careers() {
  const [rows, setRows] = useState<Row[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const [salary, setSalary] = useState<Salary[] | null>(null);
  const [onet, setOnet] = useState<Onet | null>(null);
  const [detailError, setDetailError] = useState(false);
  const [salaryError, setSalaryError] = useState(false);
  const [reloadDetails, setReloadDetails] = useState(0);
  const [salaryScale, setSalaryScale] = useState<number | null>(null);
  const [next, setNext] = useState<RoadmapStep>([]);
  const [goal, setGoal] = useState<string | null>(null);
  const [cheer, setCheer] = useState(0);
  const [evidenceBySkill, setEvidenceBySkill] = useState<Map<string, string[]>>(new Map());
  const [roadmapBySkill, setRoadmapBySkill] = useState<Set<string>>(new Set());
  const detailRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const selectedButtonRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [tapRequest, setTapRequest] = useState(0);
  const pendingMobileFocus = useRef(false);
  const nav = useNavigate();
  const toast = useToast();

  const loadCareers = () => {
    setListError("");
    setListLoading(true);
    api<{ max_lkr: number | null }>("/careers/salary/scale").then((r) => setSalaryScale(r.max_lkr)).catch(() => setSalaryScale(null));
    Promise.all([api<Row[]>("/careers/compare"), api<Profile>("/profile").catch(() => null)]).then(([r, prof]) => {
      setRows(r);
      const evidence = new Map<string, string[]>();
      const roadmap = new Set<string>();
      prof?.skills.forEach((skill) => {
        if (skill.origin === "roadmap") roadmap.add(skill.skill_uri);
        if (!EVIDENCE_SOURCES.has(skill.source)) return;
        const sources = evidence.get(skill.skill_uri) ?? [];
        if (!sources.includes(skill.source)) sources.push(skill.source);
        evidence.set(skill.skill_uri, sources);
      });
      evidence.forEach((_sources, uri) => roadmap.delete(uri));
      setEvidenceBySkill(evidence);
      setRoadmapBySkill(roadmap);
      setGoal(prof?.target_occupation_uri ?? null);
      setSel(prof?.target_occupation_uri ?? r[0]?.occupation_uri ?? null);   // open the student's goal first
    }).catch((e: unknown) => setListError((e as Error).message)).finally(() => setListLoading(false));
  };
  useEffect(() => { loadCareers(); }, []);

  async function toggleGoal(uri: string, name: string) {
    const next = goal === uri ? null : uri;
    setGoal(next);
    try {
      await api("/profile", { method: "PATCH", json: { target_occupation_uri: next } });
      if (next) { setCheer(Date.now()); toast(`${name} is your goal now. Your roadmap starts here.`); }
      else toast("Goal cleared. Pick another whenever you like.", "info");
    } catch (e) { setGoal(goal); toast((e as Error).message, "error"); }
  }
  useLayoutEffect(() => {
    if (!sel) return;
    setGap(null);
    setSalary(null);
    setOnet(null);
    setNext([]);
    setDetailError(false);
    setSalaryError(false);
  }, [sel]);

  useEffect(() => {
    if (!sel) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<{ steps: RoadmapStep[] }>("/careers/roadmap" + qs({ occupation_uri: sel, include_optional: false }), { signal })
      .then((r) => { if (!signal.aborted) setNext((r.steps[0] ?? []).slice(0, 3)); }).catch(() => {});
    api<Gap>("/careers/gap" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setGap(r); })
      .catch((e: unknown) => { if (!signal.aborted && (e as Error).name !== "AbortError") setDetailError(true); });
    api<Onet>("/careers/onet" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setOnet(r); }).catch(() => {});  // 404 = no linked O*NET occupation
    api<Salary[]>("/careers/salary" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setSalary(r); })
      .catch((e: unknown) => { if (!signal.aborted && (e as Error).name !== "AbortError") setSalaryError(true); });
    return () => controller.abort();
  }, [sel, reloadDetails]);

  const scrollBehavior = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" as const : "smooth" as const;
  useEffect(() => {
    if (!tapRequest || !window.matchMedia("(max-width: 1023px)").matches) return;
    pendingMobileFocus.current = true;
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
  }, [tapRequest]);
  useEffect(() => {
    if (pendingMobileFocus.current && headingRef.current) {
      headingRef.current.focus({ preventScroll: true });
      pendingMobileFocus.current = false;
    }
  }, [sel, gap, detailError]);
  function backToCareers() {
    listRef.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    selectedButtonRef.current?.focus({ preventScroll: true });
  }

  const current = rows.find((r) => r.occupation_uri === sel);
  const topCoverage = Math.max(0, ...rows.map((r) => r.essential_coverage));
  const topCoverageCount = rows.filter((r) => r.essential_coverage === topCoverage).length;
  const info = current ? CAREER_INFO[current.display_name] : undefined;
  const essentialTotal = gap ? gap.have_essential.length + gap.missing_essential.length : 0;
  const evidencedHave = gap?.have_essential.filter((s) => evidenceBySkill.has(s.uri)).length ?? 0;
  const selfReportedHave = gap?.have_essential.filter((s) => roadmapBySkill.has(s.uri)).length ?? 0;

  useEffect(() => {
    if (import.meta.env.DEV && rows.length) {
      rows.filter((row) => !CAREER_INFO[row.display_name]).forEach((row) => {
        console.warn(`Missing CAREER_INFO entry for career: ${row.display_name}`);
      });
    }
  }, [rows]);

  return (
    <>
      <PageHeader title="Which IT career sounds like you?"
        subtitle={`${rows.length ? `${rows.length} ` : ""}IT careers, explained in plain words, with Sri Lankan salary data where available. Each circle shows what percentage of that career's core skills you already have. Low numbers are normal in first year.`} />

      {listError && !rows.length ? <LoadError message={listError} onRetry={loadCareers} retrying={listLoading} /> : listLoading && !rows.length ? <div className="space-y-3" aria-label="Loading careers">{[0,1,2,3,4].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-ink/5" />)}</div> : <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[340px_1fr]">
        <section ref={listRef} className="card p-3 lg:sticky lg:top-24">
          <ol className="max-h-88 space-y-1 overflow-auto lg:max-h-none">
            {rows.map((r) => {
              const on = sel === r.occupation_uri;
              return (
                <li key={r.occupation_uri}>
                  <button ref={on ? selectedButtonRef : undefined} onClick={() => { setSel(r.occupation_uri); setTapRequest((n) => n + 1); }} aria-current={on}
                          className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition ${on ? "bg-brand-600 text-white" : "hover:bg-paper"}`}>
                    <Ring value={r.essential_coverage} size={46} stroke={4} tone={on ? "light" : "brand"} aria-label={`${Math.round(r.essential_coverage * 100)}% of core skills`}>
                      <span className="text-[10px] font-bold">{Math.round(r.essential_coverage * 100)}%</span>
                    </Ring>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{r.display_name}</span>
                      <span className={`block text-xs ${on ? "text-white/70" : "text-ink/50"}`}>
                        {r.missing_essential ? `${r.missing_essential} core skills to go` : "All core skills covered"}
                      </span>
                    </span>
                    {goal === r.occupation_uri && <Icon name="star" className={`h-5 w-5 shrink-0 fill-sun-400 ${on ? "text-sun-300" : "text-sun-500"}`} />}
                    {topCoverage > 0 && topCoverageCount <= 3 && r.essential_coverage === topCoverage && goal !== r.occupation_uri &&
                      <span title="You already have more of this career's key skills than any other. This doesn't measure interest or job fit."
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-sun-400 text-ink" : "bg-sun-100 text-sun-700"}`}>Closest match</span>}
                  </button>
                </li>
              );
            })}
            {!rows.length && [0, 1, 2, 3, 4].map((i) => <li key={i} className="h-14 animate-pulse rounded-2xl bg-paper" />)}
          </ol>
        </section>

        <div ref={detailRef} className="scroll-mt-32 lg:scroll-mt-24">
        {sel && current && <button type="button" onClick={backToCareers} className="mb-3 text-sm font-semibold text-brand-700 underline lg:hidden">← All careers</button>}
        {sel && current && !gap && !detailError && (
          <section key={sel} aria-label="Loading career details" className="card animate-pulse space-y-5 rounded-3xl p-6 sm:p-8">
            <div className="flex items-center gap-5">
              <div className="h-28 w-28 shrink-0 rounded-full bg-ink/5" />
              <div className="min-w-0 flex-1 space-y-3"><div className="h-8 w-2/3 rounded-xl bg-ink/5" /><div className="h-4 w-full rounded-lg bg-ink/5" /><div className="h-4 w-4/5 rounded-lg bg-ink/5" /></div>
            </div>
            <div className="h-28 rounded-2xl bg-ink/5" />
            <div className="h-48 rounded-2xl bg-ink/5" />
          </section>
        )}
        {sel && current && detailError && (
          <section key={sel} className="card rounded-3xl p-6 sm:p-8" role="alert">
            <p className="font-semibold">We couldn't load this career's details.</p>
            <button className="btn mt-4" onClick={() => { setGap(null); setSalary(null); setNext([]); setDetailError(false); setSalaryError(false); setReloadDetails((n) => n + 1); }}>Try again</button>
          </section>
        )}
        {gap && current && (
          <section key={sel} className="card animate-page space-y-7 p-0">
            {/* Hero */}
            <div className="rounded-t-3xl bg-linear-to-br from-brand-50 to-white p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-6">
                <Ring value={gap.essential_coverage} size={112} stroke={10}>
                  <span className="text-center leading-none">
                    <span className="block font-display text-3xl font-bold">{Math.round(gap.essential_coverage * 100)}%</span>
                    <span className="text-[11px] font-semibold text-ink/50">of key skills</span>
                  </span>
                </Ring>
                <SkillsInfo />
                <div className="min-w-0 flex-1">
                  <h2 ref={headingRef} tabIndex={-1} className="display flex items-center gap-2 text-3xl">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-brand-600 shadow-sm"><Icon name={info?.icon ?? "grid"} className="h-5 w-5" /></span>
                    {current.display_name}
                  </h2>
                  <p className="mt-1 text-ink/65">
                    {gap.essential_coverage === 1
                      ? "You have every core skill on this list. Nice work. Projects and experience are the next step."
                      : gap.have_essential.length === 0
                      ? "Everyone starts at zero here. Your first matching skill gets this circle moving."
                      : <>You have <b className="text-ink">{gap.have_essential.length}</b> of {essentialTotal} core skills{evidencedHave > 0 && <> ({evidencedHave} backed by evidence)</>}{selfReportedHave > 0 && <> ({selfReportedHave} self-reported from your roadmap)</>}. Nice start.</>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className={`relative ${goal === sel ? "btn-sun" : "btn-ghost"} py-3`} aria-pressed={goal === sel}
                          onClick={() => toggleGoal(sel!, current.display_name)}>
                    {goal === sel && cheer > 0 && <Confetti key={cheer} />}
                    <Icon name="star" className={`h-4 w-4 ${goal === sel ? "fill-ink wiggle" : ""}`} />
                    {goal === sel ? "My goal" : "Make this my goal"}
                  </button>
                  <button className="btn py-3" onClick={() => nav("/roadmap" + qs({ occupation: sel! }))}>
                    <Icon name="roadmap" className="h-4 w-4" /> Plan my learning
                  </button>
                </div>
              </div>

              {info ? (
                <div className="mt-6 grid gap-3 sm:grid-cols-[1.2fr_1fr]">
                  <div className="rounded-2xl bg-white p-4 shadow-sm">
                    <p className="text-xs font-semibold text-brand-600">What you'd actually do</p>
                    <p className="mt-1 text-[15px] leading-relaxed">{info.does}</p>
                  </div>
                  <div className="rounded-2xl bg-sun-50 p-4">
                    <p className="text-xs font-semibold text-sun-700">You might love it if</p>
                    <p className="mt-1 text-[15px] leading-relaxed">{info.enjoy}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {info.tools.map((t) => <span key={t} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-ink/70">{t}</span>)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-xs font-semibold text-brand-600">What you'd actually do</p>
                  <p className="mt-1 text-[15px] leading-relaxed">We're still writing a plain-words description of this career.</p>
                </div>
              )}
            </div>

            {/* Salary */}
            <div className="px-6 sm:px-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold">{((salary ?? []).filter((s) => s.sufficient).length ? (salary ?? []).filter((s) => s.sufficient) : salary ?? []).some((s) => s.period !== "month") ? "Salary in Sri Lanka" : "Monthly salary in Sri Lanka"}</h3>
                {(salary ?? []).some((s) => s.sufficient) && ((salary ?? []).filter((s) => s.sufficient).some((s) => s.includes_demo)
                  ? <span className="chip bg-sun-100 text-sun-700">Demo figures, not real</span>
                  : <span className="chip bg-leaf-50 text-leaf-700"><Icon name="check" className="mr-1 inline h-3.5 w-3.5" />Verified by the CGU</span>)}
              </div>
              {salary === null ? <div aria-label="Loading salary data" className="h-24 animate-pulse rounded-2xl bg-ink/5" />
                : salaryError ? <p className="rounded-2xl bg-paper p-4 text-sm text-ink/55">Salary data couldn't be loaded.</p>
                : <SalaryBars rows={salary.filter((s) => s.sufficient)} sharedMax={salaryScale} />}
            </div>

            {onet && <OnetPanel o={onet} />}

            {/* Skill board */}
            <div className="px-6 pb-8 sm:px-8">
              <SkillBoard have={gap.have_essential} missing={gap.missing_essential} evidenceBySkill={evidenceBySkill}
                          onOpen={(uri) => nav("/roadmap" + qs({ occupation: sel!, skill: uri }))} />

              {next.length > 0 && (
                <div className="mt-8">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-bold">Learn these first</h3>
                    <button className="text-sm font-semibold text-brand-600 hover:underline" onClick={() => nav("/roadmap" + qs({ occupation: sel! }))}>
                      See the full roadmap
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {next.map((s, i) => {
                      const g = groupOf(s.label);
                      const r = s.resources[0];
                      return (
                        <div key={s.uri} className="flex flex-col rounded-2xl border border-ink/8 bg-white p-4">
                          <div className="flex items-center gap-2">
                            <span className={`grid h-8 w-8 place-items-center rounded-lg ${g.tint}`}><Icon name={g.icon} className="h-4 w-4" /></span>
                            <span className="text-xs font-semibold text-ink/45">{i === 0 ? "First up" : "Then"}</span>
                          </div>
                          <p className="mt-2 flex-1 font-semibold leading-snug">{s.label}</p>
                          {r ? (
                            <a href={r.url} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline">
                              <Icon name="external" className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{r.title}</span>
                            </a>
                          ) : <SuggestResource skillUri={s.uri} label={s.label} />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-8 space-y-2">
                <Drawer title="Key skills you don't have yet" count={gap.missing_essential.length} tone="sun" skills={gap.missing_essential} evidenceBySkill={evidenceBySkill} />
                <Drawer title="Key skills you have" count={gap.have_essential.length} tone="leaf" skills={gap.have_essential} evidenceBySkill={evidenceBySkill} />
                <Drawer title="Nice to have, to stand out" count={gap.missing_optional.length} tone="plain" skills={gap.missing_optional} evidenceBySkill={evidenceBySkill} />
              </div>
            </div>
          </section>
        )}
        </div>
      </div>}
    </>
  );
}

function OnetPanel({ o }: { o: Onet }) {
  const [more, setMore] = useState(false);
  const tasks = more ? o.tasks : o.tasks.slice(0, 4);
  return (
    <div className="px-6 sm:px-8">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-bold">On the job</h3>
        <span className="chip bg-brand-50 text-brand-700" title={o.mapping_note}>O*NET: {o.title}</span>
        {o.job_zone_name && <span className="chip bg-ink/5 text-ink/65" title={o.job_zone_education ?? undefined}>{o.job_zone_name.replace(/^Job Zone [^:]+: /, "")}</span>}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1.3fr_1fr]">
        <div className="self-start rounded-2xl border border-ink/8 bg-white p-4">
          <p className="text-xs font-semibold text-brand-600">Typical tasks</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed">{tasks.map((t) => <li key={t}>{t}</li>)}</ul>
          {o.tasks.length > 4 && <button className="mt-2 text-sm font-semibold text-brand-600 hover:underline" aria-expanded={more} onClick={() => setMore((m) => !m)}>{more ? "Show fewer" : `Show all ${o.tasks.length}`}</button>}
        </div>
        <div className="space-y-3">
          {o.in_demand_technologies.length > 0 && <div className="rounded-2xl bg-paper p-4">
            <p className="text-xs font-semibold text-ink/60">Technologies employers ask for</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{o.in_demand_technologies.map((t) => <span key={t} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-ink/70">{t}</span>)}</div>
          </div>}
          {(o.top_skills.length > 0 || o.top_knowledge.length > 0) && <div className="rounded-2xl bg-paper p-4 text-sm">
            {o.top_skills.length > 0 && <p><span className="text-xs font-semibold text-ink/60">Most important skills: </span>{o.top_skills.map((r) => r.name).join(", ")}</p>}
            {o.top_knowledge.length > 0 && <p className="mt-1.5"><span className="text-xs font-semibold text-ink/60">Knowledge: </span>{o.top_knowledge.map((r) => r.name).join(", ")}</p>}
          </div>}
          {o.sample_titles.length > 0 && <p className="px-1 text-sm text-ink/65"><span className="text-xs font-semibold text-ink/60">Job titles you'll see: </span>{o.sample_titles.join(" · ")}</p>}
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-ink/45">{o.mapping_note} {o.attribution}</p>
    </div>
  );
}

function SalaryBars({ rows, sharedMax }: { rows: Salary[]; sharedMax: number | null }) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [exampleOpen, setExampleOpen] = useState(false);
  if (!rows.length) return <p className="rounded-2xl bg-paper p-4 text-sm text-ink/55">Not enough verified salary evidence for this role yet.</p>;
  const vals = rows.flatMap((r) => [r.median_min_lkr, r.median_max_lkr]).filter((n): n is number => n != null);
  if (!vals.length) return <p className="rounded-2xl bg-paper p-4 text-sm text-ink/55">Not enough verified salary evidence for this role yet.</p>;
  const step = (n: number) => n > 500_000 ? 100_000 : 50_000;
  const roundMax = (n: number) => Math.ceil(n / step(n)) * step(n);
  const hi = roundMax(sharedMax && sharedMax > 0 ? sharedMax : Math.max(...vals));
  const pos = (n: number) => Math.max(0, Math.min(100, n / hi * 100));
  const orderedRows = [...rows].sort((a, b) => {
    const order: Record<string, number> = { entry: 0, mid: 1, senior: 2 };
    return (order[a.experience_level] ?? 3) - (order[b.experience_level] ?? 3) || a.experience_level.localeCompare(b.experience_level);
  });
  const levelNames: Record<string, string> = { entry: "Entry level", mid: "Mid level", senior: "Senior" };
  const levelName = (level: string) => levelNames[level] ?? level;
  const includesDemo = rows.some((row) => row.includes_demo);
  const sourceCount = (row: Salary) => row.includes_demo ? row.observations : row.real_observations;
  const observations = rows.reduce((sum, row) => sum + sourceCount(row), 0);
  const periodValues = new Set(rows.map((row) => row.period));
  const payValues = new Set(rows.map((row) => row.gross_or_net));
  const periodName = (value: string) => value === "month" ? "Monthly" : value === "year" ? "Yearly" : value === "mixed" ? "Mixed period" : value;
  const payName = (value: string) => value === "net" ? "take-home" : value;
  const period = periodValues.size === 1 ? periodName(rows[0].period) : "Mixed period";
  const payType = payValues.size === 1 ? payName(rows[0].gross_or_net) : "mixed";
  const latest = rows.map((row) => row.latest_observation).filter((value): value is string => !!value).sort().at(-1);
  const latestDate = latest ? new Date(`${latest}T00:00:00`) : null;
  const latestLabel = latestDate ? new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(latestDate) : null;
  const staleBoundary = new Date();
  staleBoundary.setMonth(staleBoundary.getMonth() - 18);
  const stale = !!latestDate && latestDate < staleBoundary;
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 text-xs text-ink/55">
        <p className="flex-1">Typical range: the middle value of the lowest and highest salaries in each advert or survey. Real offers can be lower or higher.</p>
        <div className="relative shrink-0">
          <button type="button" aria-label="How the typical range is calculated" aria-expanded={exampleOpen} onClick={() => setExampleOpen((open) => !open)} className="hit-44 grid h-6 w-6 place-items-center rounded-full border border-ink/20 font-bold text-ink/60">i</button>
          {exampleOpen && <div role="note" className="absolute right-0 z-10 mt-1 w-64 rounded-xl border border-ink/10 bg-white p-3 text-xs text-ink shadow-lg">If 3 adverts offer 80k–120k, 90k–140k and 100k–150k, the typical range is 90k – 140k.</div>}
        </div>
      </div>
      {orderedRows.map((s) => {
        const a = s.median_min_lkr, b = s.median_max_lkr;
        if (a == null && b == null) return null;
        const count = sourceCount(s);
        const name = levelName(s.experience_level);
        const rangeLabel = a == null ? `Up to ${lkr(b)}` : b == null ? `From ${lkr(a)}` : `Typical: ${lkr(a)} – ${lkr(b)}`;
        const periodSuffix = s.period === "month" ? " a month" : s.period === "year" ? " a year" : " (mixed periods)";
        const paySuffix = s.gross_or_net === "net" ? ", take-home" : "";
        const barValue = a ?? b!;
        return (
          <div key={s.experience_level} role="img" aria-label={`${name}, ${a == null ? `up to ${lkr(b)}` : b == null ? `from ${lkr(a)}` : `typical ${lkr(a)} to ${lkr(b)}`}${periodSuffix}${paySuffix}, median of ${count} source${count === 1 ? "" : "s"}.`} className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:grid-cols-[88px_minmax(0,1fr)]">
            <span className="text-sm font-semibold">{name}</span>
            <div className="relative h-8 rounded-full bg-paper">
              {Array.from({ length: 5 }, (_, i) => <span key={i} aria-hidden="true" className="absolute inset-y-0 border-l border-ink/10" style={{ left: `${i * 25}%` }} />)}
              <div className="absolute inset-y-1.5 rounded-full bg-brand-500 transition-all duration-700"
                   style={{ left: `${pos(a ?? barValue)}%`, width: `${Math.max(pos(b ?? barValue) - pos(a ?? barValue), 3)}%` }} />
            </div>
            <span className="col-start-2 min-w-0 text-sm font-semibold sm:col-start-2">{rangeLabel}<span className="block font-normal text-ink/50">median of {count} source{count === 1 ? "" : "s"}</span></span>
          </div>
        );
      })}
      <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 sm:grid-cols-[88px_minmax(0,1fr)]">
        <span />
        <div className="flex justify-between text-[10px] text-ink/50">{Array.from({ length: 5 }, (_, i) => {
          const value = hi * i / 4;
          const label = value === 0 ? "0" : value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : `${Math.round(value / 1000)}k`;
          return <span key={i} className="relative"><span>{label}</span><span className="sr-only">Rs. {Math.round(value).toLocaleString("en-LK")}</span></span>;
        })}</div>
      </div>
      <p className="text-xs text-ink/50">{period}, {payType}. Median of {observations} source{observations === 1 ? "" : "s"} {includesDemo ? "including demo figures" : "reviewed by the CGU"}.{latestLabel ? ` Latest from ${latestLabel}${stale ? " · may be out of date" : ""}.` : ""}</p>
      {rows.some((row) => row.sources.length > 0) && <div>
        <button type="button" className="text-xs font-semibold text-brand-700 underline" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen((open) => !open)}>Sources</button>
        {sourcesOpen && <ul className="mt-2 space-y-2 text-xs text-ink/60">{orderedRows.map((row) => <li key={row.experience_level}><span className="font-semibold text-ink/75">{levelName(row.experience_level)}: </span>{row.sources.length ? row.sources.join(", ") : "No source names recorded"}</li>)}</ul>}
      </div>}
    </div>
  );
}

/** Every essential skill is one tile. Owned tiles fill in, so the board fills up as the student learns. */
function SkillBoard({ have, missing, evidenceBySkill, onOpen }: { have: Skill[]; missing: Skill[]; evidenceBySkill: Map<string, string[]>; onOpen: (uri: string) => void }) {
  const tiles = [...have.map((s) => ({ ...s, owned: true, sources: evidenceBySkill.get(s.uri) ?? [] })), ...missing.map((s) => ({ ...s, owned: false, sources: [] as string[] }))];
  const [picked, setPicked] = useState<(typeof tiles)[number] | null>(null);
  const touchLike = useMediaQuery("(hover: none)");
  const boardRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef<string | null>(null);
  useEffect(() => {
    const clearOutside = (e: PointerEvent) => {
      if (!boardRef.current?.contains(e.target as Node)) setPicked(null);
    };
    document.addEventListener("pointerdown", clearOutside);
    return () => document.removeEventListener("pointerdown", clearOutside);
  }, []);
  return (
    <div ref={boardRef}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h3 className="font-display text-lg font-bold">Your skill board</h3>
          <button className="text-sm font-semibold text-brand-600 hover:underline" onClick={() => onOpen("")}>Open as a map</button>
        </div>
        <div className="grid w-full grid-cols-2 gap-x-3 gap-y-2 text-[11px] font-medium leading-snug text-ink/55 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-4 sm:text-xs">
          <span className="flex min-w-0 items-center gap-1.5"><span className="h-3 w-3 shrink-0 rounded bg-leaf-500" />You have it</span>
          <span className="flex min-w-0 items-center gap-1.5"><span className="h-3 w-3 shrink-0 rounded border-2 border-dashed border-ink/25" />Not yet</span>
          <span className="col-span-2 flex min-w-0 items-center gap-1.5 sm:col-span-1"><EvidenceBadge sources={["github"]} iconOnly />Backed by GitHub, LinkedIn or a certificate</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" onPointerLeave={(e) => { if (e.pointerType === "mouse") setPicked(null); }}>
        {tiles.map((t, i) => {
          const g = groupOf(t.label);
          return (
            <button key={t.uri} aria-label={`${t.label}: ${t.owned ? "you have this" : "not on your profile yet"}${t.sources.length ? ", backed by evidence" : ""}`} title={t.label}
                    onPointerEnter={(e) => { if (e.pointerType === "mouse") setPicked(t); }} onPointerDown={(e) => { pointerType.current = e.pointerType; }}
                    onFocus={() => setPicked(t)} onClick={() => {
                      const type = pointerType.current;
                      pointerType.current = null;
                      if ((type === "touch" || type === "pen") && picked?.uri !== t.uri) { setPicked(t); return; }
                      onOpen(t.uri);
                    }}
                    style={{ animationDelay: `${i * 18}ms` }}
                    className={`relative grid h-11 w-11 animate-pop place-items-center rounded-lg transition hover:scale-110 sm:h-10 sm:w-10
                                ${t.owned ? "bg-leaf-500 text-white" : "border-2 border-dashed border-ink/20 bg-white text-ink/35 hover:border-brand-400 hover:text-brand-600"}
                                ${picked?.uri === t.uri ? "ring-4 ring-ink/15" : ""}`}>
              <Icon name={t.owned ? "check" : picked?.uri === t.uri ? g.icon : "lock"} className="h-4 w-4" />
              {t.sources.length > 0 && <span className="absolute -top-1 -right-1"><EvidenceBadge sources={t.sources} iconOnly /></span>}
            </button>
          );
        })}
      </div>
      <div className="mt-3 min-h-6 text-sm" aria-live="polite">
        {picked
          ? <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 break-words"><b>{picked.label}</b> <span className={picked.owned ? "text-leaf-700" : "text-brand-700"}>{picked.owned ? "you have this." : "not on your profile yet."}</span></span>
              <button type="button" className="shrink-0 font-semibold text-brand-700 underline" onClick={() => onOpen(picked.uri)}>Open on skill map →</button>
            </div>
          : <span className="text-ink/45">{touchLike ? "Tap a tile to see the skill, tap again to open it on your skill map." : "Point at a tile to peek, click it to open it on your skill map."} {have.length} of {tiles.length} on your profile.</span>}
      </div>
    </div>
  );
}

function Drawer({ title, count, tone, skills, evidenceBySkill }: { title: string; count: number; tone: "sun" | "leaf" | "plain"; skills: Skill[]; evidenceBySkill: Map<string, string[]> }) {
  if (!count) return null;
  const chip = { sun: "bg-sun-50 text-sun-700", leaf: "bg-leaf-50 text-leaf-700", plain: "bg-paper text-ink/75" }[tone];
  const badge = { sun: "bg-sun-100 text-sun-700", leaf: "bg-leaf-100 text-leaf-700", plain: "bg-ink/8 text-ink/60" }[tone];
  return (
    <details className="group rounded-2xl border border-ink/8 open:bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm font-semibold">
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${badge}`}>{count}</span>
        <span className="flex-1">{title}</span>
        <Icon name="chevron" className="h-4 w-4 text-ink/40 transition group-open:rotate-90" />
      </summary>
      <div className="flex flex-wrap gap-1.5 px-4 pb-4">
        {skills.map((s) => <span key={s.uri} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium ${chip}`}>{s.label}<EvidenceBadge sources={evidenceBySkill.get(s.uri) ?? []} iconOnly /></span>)}
      </div>
    </details>
  );
}
