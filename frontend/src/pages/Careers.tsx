import { RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs } from "../api";
import { Benchmark, DetailTabs, Gap, JobPanel, Loadable, Onet, PanelLoading, PayPanel, RoadmapStep, Salary, SkillsPanel, StartPanel, TabId } from "../components/CareerDetails";
import { Answers, CareerMap, CareerRow, MatchGame } from "../components/CareerMap";
import { CAREER_INFO, Confetti, EVIDENCE_SOURCES, Icon, LoadError, PageHeader, useToast } from "../ui";

type ProfileSkill = { skill_uri: string; source: string; origin?: string };
type Profile = { target_occupation_uri: string | null; skills: ProfileSkill[] };

export default function Careers() {
  const [rows, setRows] = useState<CareerRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("job");
  const [playing, setPlaying] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [gap, setGap] = useState<Gap | null>(null);
  const [salary, setSalary] = useState<Salary[] | null>(null);
  const [onet, setOnet] = useState<Loadable<Onet>>(undefined);
  const [next, setNext] = useState<Loadable<RoadmapStep>>(undefined);
  const [detailError, setDetailError] = useState(false);
  const [salaryError, setSalaryError] = useState(false);
  const [reloadDetails, setReloadDetails] = useState(0);
  const [salaryScale, setSalaryScale] = useState<number | null>(null);
  const [benchmark, setBenchmark] = useState<Benchmark | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [cheer, setCheer] = useState(0);
  const [evidenceBySkill, setEvidenceBySkill] = useState<Map<string, string[]>>(new Map());
  const [roadmapBySkill, setRoadmapBySkill] = useState<Set<string>>(new Set());
  const [tapRequest, setTapRequest] = useState(0);
  const mapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nav = useNavigate();
  const toast = useToast();

  const loadCareers = () => {
    setListError("");
    setListLoading(true);
    api<{ max_lkr: number | null }>("/careers/salary/scale").then((r) => setSalaryScale(r.max_lkr)).catch(() => setSalaryScale(null));
    api<Benchmark>("/careers/salary/benchmark").then(setBenchmark).catch(() => setBenchmark(null));
    Promise.all([api<CareerRow[]>("/careers/compare"), api<Profile>("/profile").catch(() => null)]).then(([r, prof]) => {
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
      setPlaying(!!prof && !prof.target_occupation_uri);   // no goal yet: start with the match game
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
    setOnet(undefined);
    setNext(undefined);
    setDetailError(false);
    setSalaryError(false);
  }, [sel, reloadDetails]);

  useEffect(() => {
    if (!sel) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<{ steps: RoadmapStep[] }>("/careers/roadmap" + qs({ occupation_uri: sel, include_optional: false }), { signal })
      .then((r) => { if (!signal.aborted) setNext((r.steps[0] ?? []).slice(0, 3)); }).catch(() => { if (!signal.aborted) setNext(null); });
    api<Gap>("/careers/gap" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setGap(r); }).catch(() => { if (!signal.aborted) setDetailError(true); });
    api<Onet>("/careers/onet" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setOnet(r); }).catch(() => { if (!signal.aborted) setOnet(null); });  // 404 = no linked O*NET occupation
    api<Salary[]>("/careers/salary" + qs({ occupation_uri: sel }), { signal })
      .then((r) => { if (!signal.aborted) setSalary(r); }).catch(() => { if (!signal.aborted) setSalaryError(true); });
    return () => controller.abort();
  }, [sel, reloadDetails]);

  // On small screens the career card sits below the map, so bring it into view after a tap.
  const scrollBehavior = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" as const : "smooth" as const;
  const stacked = () => window.matchMedia("(max-width: 1023px)").matches;
  useEffect(() => {
    if (!tapRequest || !stacked()) return;
    panelRef.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    headingRef.current?.focus({ preventScroll: true });
  }, [tapRequest]);
  function backToMap() {
    mapRef.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    mapRef.current?.querySelector<HTMLButtonElement>("button[aria-pressed=true]")?.focus({ preventScroll: true });
  }
  function openCareer(uri: string) {
    setSel(uri);
    setPlaying(false);
    setTapRequest((n) => n + 1);
  }

  useEffect(() => {
    if (import.meta.env.DEV) rows.filter((row) => !CAREER_INFO[row.display_name])
      .forEach((row) => console.warn(`Missing CAREER_INFO entry for career: ${row.display_name}`));
  }, [rows]);

  const current = rows.find((r) => r.occupation_uri === sel);
  const topCoverage = Math.max(0, ...rows.map((r) => r.essential_coverage));
  const leaders = rows.filter((r) => r.essential_coverage === topCoverage).map((r) => r.occupation_uri);
  const closest = new Set(topCoverage > 0 && leaders.length <= 3 ? leaders : []);
  const toRoadmap = (skill?: string) => nav("/roadmap" + qs({ occupation: sel!, skill }));

  return (
    <>
      <PageHeader title="Which IT career sounds like you?"
        subtitle="Tap a career to look inside, or play the match game if you're not sure where to begin." />

      {listError && !rows.length ? <LoadError message={listError} onRetry={loadCareers} retrying={listLoading} />
        : !rows.length && listLoading ? <div role="status" aria-label="Loading careers" className="h-130 animate-pulse rounded-3xl bg-ink/5" />
        : !rows.length ? <p className="card">No careers have been added yet.</p>
        : <>
          <section aria-label="Career map" className="grid rounded-3xl bg-brand-600 p-3 lg:grid-cols-[minmax(0,1fr)_368px]">
            <div ref={mapRef} className="min-w-0 scroll-mt-32 pb-2 lg:scroll-mt-24">
              <p className="px-3 pt-2 text-sm text-white">The closer a career is to you, the more of its core skills you already have. Being far away is normal in first year.</p>
              <CareerMap rows={rows} selected={playing ? null : sel} goal={goal} answers={answers} closest={closest} onSelect={openCareer} />
            </div>
            <div ref={panelRef} className={`flex min-h-115 min-w-0 scroll-mt-24 flex-col rounded-2xl bg-white p-5 ${playing ? "max-lg:order-first" : ""}`}>
              {playing ? (
                <MatchGame rows={rows} answers={answers} onAnswer={(uri, answer) => setAnswers((a) => ({ ...a, [uri]: answer }))}
                           onRestart={() => setAnswers({})} onOpen={openCareer} onClose={() => setPlaying(false)} />
              ) : current && (
                <CareerCard key={current.occupation_uri} row={current} gap={gap} headingRef={headingRef}
                            evidenced={gap?.have_essential.filter((s) => evidenceBySkill.has(s.uri)).length ?? 0}
                            selfReported={gap?.have_essential.filter((s) => roadmapBySkill.has(s.uri)).length ?? 0}
                            isGoal={goal === current.occupation_uri} cheer={cheer}
                            onGoal={() => toggleGoal(current.occupation_uri, current.display_name)} onPlan={() => toRoadmap()}
                            onPlay={() => setPlaying(true)} onBack={backToMap} />
              )}
            </div>
          </section>

          {!playing && current && (detailError ? (
            <section className="card mt-5" role="alert">
              <p className="font-semibold">We couldn't load this career's details.</p>
              <button className="btn mt-4" onClick={() => setReloadDetails((n) => n + 1)}>Try again</button>
            </section>
          ) : (
            <DetailTabs tab={tab} onTab={setTab}>
              {tab === "job" && <JobPanel key={sel} onet={onet} />}
              {tab === "pay" && <PayPanel salary={salary} failed={salaryError} sharedMax={salaryScale} benchmark={benchmark} />}
              {tab === "skills" && (gap ? <SkillsPanel key={sel} gap={gap} evidenceBySkill={evidenceBySkill} onOpen={toRoadmap} /> : <PanelLoading label="Loading skills" />)}
              {tab === "start" && <StartPanel next={next} complete={gap?.essential_coverage === 1} onRoadmap={() => toRoadmap()} />}
            </DetailTabs>
          ))}
        </>}
    </>
  );
}

/** The short version of one career. Everything longer lives in the tabs below the map. */
function CareerCard({ row, gap, evidenced, selfReported, isGoal, cheer, headingRef, onGoal, onPlan, onPlay, onBack }: {
  row: CareerRow; gap: Gap | null; evidenced: number; selfReported: number; isGoal: boolean; cheer: number;
  headingRef: RefObject<HTMLHeadingElement | null>; onGoal: () => void; onPlan: () => void; onPlay: () => void; onBack: () => void;
}) {
  const info = CAREER_INFO[row.display_name];
  const have = gap?.have_essential.length ?? 0;
  const total = have + (gap?.missing_essential.length ?? 0);
  const proof = [evidenced > 0 && `${evidenced} backed by evidence`, selfReported > 0 && `${selfReported} self-reported from your roadmap`].filter(Boolean).join(", ");
  return (
    <div className="flex flex-1 animate-page flex-col">
      <button type="button" onClick={onBack} className="mb-3 w-fit text-sm font-semibold text-brand-700 underline lg:hidden">Back to the map</button>
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sun-400"><Icon name={info?.icon ?? "grid"} className="h-6 w-6" /></span>
      <h2 ref={headingRef} tabIndex={-1} className="display mt-3 text-3xl leading-tight outline-none">{row.display_name}</h2>
      <p className="mt-2 leading-relaxed text-ink/80">{info?.does ?? "We're still writing a plain-words description of this career."}</p>
      {info && <div className="mt-3 flex flex-wrap gap-1.5">{info.tools.map((t) => <span key={t} className="chip">{t}</span>)}</div>}

      <div className="my-5">
        <div className="h-3 overflow-hidden rounded-full bg-ink/8"><div className="h-full rounded-full bg-leaf-500 transition-all duration-700" style={{ width: `${row.essential_coverage * 100}%` }} /></div>
        <p className="mt-2 min-h-10 text-sm text-ink/65">
          {!gap ? `${row.missing_essential} core skills to go`
            : have === 0 ? "Everyone starts at zero here. Your first matching skill gets this bar moving."
            : <><b className="text-ink">{have} of {total}</b> core skills{proof && ` (${proof})`}</>}
        </p>
      </div>

      <div className="mt-auto space-y-2">
        <button type="button" className="btn w-full py-3" onClick={onPlan}><Icon name="roadmap" className="h-4 w-4" /> Plan my learning</button>
        <button type="button" className={`relative w-full py-3 ${isGoal ? "btn-sun" : "btn-ghost"}`} aria-pressed={isGoal} onClick={onGoal}>
          {isGoal && cheer > 0 && <Confetti key={cheer} />}
          <Icon name="star" className={`h-4 w-4 ${isGoal ? "fill-ink wiggle" : ""}`} />{isGoal ? "My goal" : "Make this my goal"}
        </button>
        <button type="button" className="w-full rounded-full py-2 text-sm font-semibold text-brand-700 hover:underline" onClick={onPlay}>Not sure? Play the match game</button>
      </div>
    </div>
  );
}
