import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, Career, qs, Skill } from "../api";
import { Confetti, EVIDENCE_SOURCES, Icon, LoadError, PageHeader, Ring, SkillsInfo, useToast } from "../ui";
import RoadPath, { RoadSkill } from "../components/RoadPath";
import SkillMap, { MapNode } from "../components/SkillMap";
import SuggestResource from "../components/SuggestResource";

type Resource = { title: string; provider: string; url: string; is_local: boolean; cost_lkr: number | null };
type Step = { uri: string; label: string; resources: Resource[] }[];
type Roadmap = { essential_coverage: number; ordered_by_prerequisites: boolean; steps: Step[]; full_steps: RoadSkill[][] };
type Status = "not_started" | "in_progress" | "completed";
type Profile = { target_occupation_uri: string | null; skills: { skill_uri: string; label?: string; source: string; origin?: string }[] };
const STATES: { id: Status; label: string }[] = [
  { id: "not_started", label: "Not yet" }, { id: "in_progress", label: "Learning" }, { id: "completed", label: "Done" },
];

export default function RoadmapPage() {
  const toast = useToast();
  const confirmTitleId = useId();
  const confirmDescriptionId = useId();
  const notYetRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [params, setParams] = useSearchParams();
  const [careers, setCareers] = useState<Career[]>([]);
  const [careersLoading, setCareersLoading] = useState(true);
  const [careersError, setCareersError] = useState("");
  const [goal, setGoal] = useState<string | null | undefined>(undefined);   // undefined = profile not loaded yet
  // Wait for the profile before falling back, so the page doesn't load one roadmap and then jump to the goal.
  const occ = params.get("occupation") ?? (goal === undefined ? undefined : goal ?? careers[0]?.uri);
  const [rm, setRm] = useState<Roadmap | null>(null);
  const [rmLoading, setRmLoading] = useState(true);
  const [rmError, setRmError] = useState("");
  const [status, setStatus] = useState<Record<string, Status>>({});
  const statusRef = useRef(status);
  const [optional, setOptional] = useState(false);
  const [celebration, setCelebration] = useState<{ uri: string; at: number } | null>(null);
  const occRef = useRef(occ);
  const optionalRef = useRef(optional);
  const loadSeq = useRef(0);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  occRef.current = occ;
  optionalRef.current = optional;
  statusRef.current = status;

  const [stepCheer, setStepCheer] = useState<number | null>(null);
  const [have, setHave] = useState<Skill[]>([]);
  const [evidenceBySkill, setEvidenceBySkill] = useState<Map<string, string[]>>(new Map());
  const [skillLabels, setSkillLabels] = useState<Map<string, string>>(new Map());
  const rememberLabels = (pairs: [string, string][]) => {
    setSkillLabels((current) => {
      let next: Map<string, string> | undefined;
      for (const [uri, label] of pairs) {
        if (label && label !== uri && !current.has(uri)) {
          next ??= new Map(current);
          next.set(uri, label);
        }
      }
      return next ?? current;
    });
  };
  const [pendingDone, setPendingDone] = useState<{ uri: string; label: string } | null>(null);
  useEffect(() => {
    if (pendingDone) notYetRef.current?.focus();
  }, [pendingDone]);
  const closeDoneConfirmation = () => {
    setPendingDone(null);
    returnFocusRef.current?.focus();
    returnFocusRef.current = null;
  };
  const viewParam = params.get("view");
  const view = viewParam === "list" || viewParam === "map" ? viewParam : "road";
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    v === null ? next.delete(k) : next.set(k, v);
    if (k === "occupation") next.delete("skill");
    setParams(next, { replace: true });
  };
  const loadCareers = () => {
    setCareersError(""); setCareersLoading(true);
    api<Career[]>("/careers").then(setCareers).catch((e: unknown) => setCareersError((e as Error).message)).finally(() => setCareersLoading(false));
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    loadCareers();
    api<Profile>("/profile").then((p) => {
      setGoal(p.target_occupation_uri);
      const evidence = new Map<string, string[]>();
      rememberLabels(p.skills.map((s) => [s.skill_uri, s.label ?? s.skill_uri]));
      p.skills.forEach(({ skill_uri, source }) => {
        if (!EVIDENCE_SOURCES.has(source)) return;
        const sources = evidence.get(skill_uri) ?? [];
        if (!sources.includes(source)) sources.push(source);
        evidence.set(skill_uri, sources);
      });
      setEvidenceBySkill(evidence);
    }).catch(() => setGoal(null));
  }, []);
  // `fresh` clears the page first (new career or filter). Progress updates refresh in place, so the page doesn't jump.
  const load = (fresh = false) => {
    const requestedOcc = occRef.current;
    const requestedOptional = optionalRef.current;
    const seq = ++loadSeq.current;
    const isCurrent = () => seq === loadSeq.current
      && requestedOcc === occRef.current && requestedOptional === optionalRef.current;
    if (!requestedOcc) { setRmLoading(true); return; }
    if (fresh) setRm(null);
    setRmError(""); setRmLoading(true);
    api<Roadmap>("/careers/roadmap" + qs({ occupation_uri: requestedOcc, include_optional: requestedOptional })).then((r) => {
      if (!isCurrent()) return;
      rememberLabels(r.steps.flatMap((step) => step.map((s) => [s.uri, s.label] as [string, string])));
      setRm(r);
    })
      .catch((e: unknown) => { if (isCurrent()) setRmError((e as Error).message); })
      .finally(() => { if (isCurrent()) setRmLoading(false); });
    api<Record<string, Status>>("/profile/milestones" + qs({ occupation_uri: requestedOcc }))
      .then((result) => { if (isCurrent()) setStatus(result); }).catch(() => {});
    api<{ have_essential: Skill[]; have_optional: Skill[] }>("/careers/gap" + qs({ occupation_uri: requestedOcc }))
      .then((g) => {
        if (!isCurrent()) return;
        rememberLabels([...g.have_essential, ...g.have_optional].map((s) => [s.uri, s.label]));
        setHave(requestedOptional ? [...g.have_essential, ...g.have_optional] : g.have_essential);
      }).catch(() => {});
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (reloadTimer.current !== null) {
      clearTimeout(reloadTimer.current);
      reloadTimer.current = null;
    }
    load(true);
    return () => {
      ++loadSeq.current;
      if (reloadTimer.current !== null) {
        clearTimeout(reloadTimer.current);
        reloadTimer.current = null;
      }
    };
  }, [occ, optional]);

  async function setTo(uri: string, label: string, s: Status, confirmed = false) {
    rememberLabels([[uri, label]]);
    if (s === "completed" && !confirmed) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPendingDone({ uri, label });
      return;
    }
    if (confirmed) closeDoneConfirmation();
    else setPendingDone(null);
    const occupation = occ;
    const before = statusRef.current[uri] ?? "not_started";
    if (before === s && occRef.current === occupation) return;
    if (occRef.current === occupation) setStatus((m) => ({ ...m, [uri]: s })); // feels instant; the server confirms below
    const step = rm?.steps.findIndex((st) => st.some((x) => x.uri === uri)) ?? -1;
    const stepNowDone = s === "completed" && step >= 0
      && rm!.steps[step].every((x) => x.uri === uri || status[x.uri] === "completed");
    if (s === "completed") { setCelebration({ uri, at: Date.now() }); if (stepNowDone) setStepCheer(step); }
    try {
      await api("/profile/milestones", { method: "PUT", json: { occupation_uri: occupation, skill_uri: uri, status: s } });
      if (s === "completed") {
        toast(`${label} marked done. Added to My skills as self-reported.`, "ok", {
          label: "Undo", run: () => { void setTo(uri, label, before, true); },
        });
        // Completed skills join the profile and drop off the roadmap; let the celebration play first.
        if (mounted.current) {
          if (reloadTimer.current !== null) clearTimeout(reloadTimer.current);
          reloadTimer.current = setTimeout(() => {
            reloadTimer.current = null;
            if (mounted.current) loadRef.current();
          }, 1100);
        }
      } else {
        if (confirmed) {
          const restoredLabel = STATES.find((state) => state.id === s)?.label ?? s;
          toast(`${label} moved back to ${restoredLabel}`, "info");
        }
        load();
      }
    } catch (e) {
      if (occRef.current === occupation) setStatus((m) => ({ ...m, [uri]: before }));
      if (s === "completed") { setCelebration(null); setStepCheer(null); }
      toast((e as Error).message, "error");
    }
  }

  // Completed skills leave rm.steps once they are in the profile, so count them from the milestones instead.
  const all = rm?.steps.flat() ?? [];
  const inSteps = new Set(all.map((s) => s.uri));
  const completedUris = Object.keys(status).filter((u) => status[u] === "completed");
  // The road shows the whole path, so there the count also includes skills the student already had.
  const path = rm?.full_steps.flat() ?? [];
  const done = view === "road" ? path.filter((s) => s.known || status[s.uri] === "completed").length : completedUris.length;
  const total = view === "road" ? path.length : all.length + completedUris.filter((u) => !inSteps.has(u)).length;
  const learning = all.filter((s) => status[s.uri] === "in_progress").length;
  const career = careers.find((c) => c.uri === occ);

  // One node per skill: skills you have sit in the middle ring, the roadmap's skills sit further out.
  const mapNodes = useMemo<MapNode[]>(() => {
    const out: MapNode[] = have.map((s) => ({ uri: s.uri, label: s.label, status: "unlocked", step: null, resources: [], evidence: evidenceBySkill.has(s.uri), evidenceSources: evidenceBySkill.get(s.uri) }));
    const seen = new Set(out.map((n) => n.uri));
    rm?.steps.forEach((step, i) => step.forEach((s) => {
      if (seen.has(s.uri)) return;
      const st = status[s.uri];
      out.push({ uri: s.uri, label: s.label, step: i, resources: s.resources,
        status: st === "completed" ? "unlocked" : st === "in_progress" ? "learning" : "locked" });
    }));
    return out;
  }, [have, rm, status, evidenceBySkill]);

  return (
    <>
      <PageHeader title="Your roadmap"
        aside={
          <div className="inline-flex rounded-full bg-white p-1 shadow-sm ring-1 ring-ink/8" role="tablist" aria-label="Roadmap view">
            {([["road", "Road", "roadmap"], ["map", "Skill map", "brain"], ["list", "Step list", "layers"]] as const).map(([id, label, icon]) => (
              <button key={id} role="tab" aria-selected={view === id} onClick={() => setParam("view", id === "road" ? null : id)}
                      className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold whitespace-nowrap transition sm:px-4 ${view === id ? "bg-ink text-white" : "text-ink/60 hover:text-ink"}`}>
                <Icon name={icon} className="hidden h-4 w-4 sm:block" />{label}
              </button>
            ))}
          </div>
        }
        subtitle={<>The skills you still need for <b className="text-ink">{career?.display_name ?? "this career"}</b>, step by step. Mark each one as you go.</>} />

      {/* Control bar */}
      <div className="card mb-8 flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold text-ink/55 sm:flex-none">
          Career
          <select className="input font-semibold text-ink" value={occ ?? ""} onChange={(e) => setParam("occupation", e.target.value)}>
            {careers.map((c) => <option key={c.uri} value={c.uri}>{c.display_name}</option>)}
          </select>
        </label>
        <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
          <span className="relative inline-flex">
            <input type="checkbox" className="peer sr-only" checked={optional} onChange={(e) => setOptional(e.target.checked)} />
            <span className="h-6 w-11 rounded-full bg-ink/20 transition peer-checked:bg-brand-600 peer-focus-visible:ring-4 peer-focus-visible:ring-brand-100" />
            <span className="absolute top-1 left-1 h-4 w-4 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
          </span>
          Include nice-to-have skills
        </label>
        {rm && total > 0 && (
          <div className="flex flex-1 items-center gap-4 sm:justify-end">
            <div className="min-w-[10rem] flex-1 sm:max-w-xs">
              <div className="mb-1.5 flex justify-between text-xs font-semibold">
                <span>{done} of {total} done</span>
                {learning > 0 && <span className="text-sun-700">{learning} learning now</span>}
              </div>
              <div className="flex h-3 overflow-hidden rounded-full bg-paper">
                <div className="bg-leaf-500 transition-all duration-700" style={{ width: `${(done / total) * 100}%` }} />
                <div className="bg-sun-400 transition-all duration-700" style={{ width: `${(learning / total) * 100}%` }} />
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Ring value={rm.essential_coverage} size={52} stroke={5}>
                <span className="text-xs font-bold">{Math.round(rm.essential_coverage * 100)}%</span>
              </Ring>
              <SkillsInfo />
            </div>
          </div>
        )}
      </div>

      {view === "road" && rm && career && rm.full_steps.length > 0 && (
        <RoadPath key={`${occ}-${optional}`} career={career.display_name} steps={rm.full_steps} status={status}
                  ordered={rm.ordered_by_prerequisites} focus={params.get("skill")}
                  renderSkill={(s) => {
                    const milestone = status[s.uri];
                    if (s.known && milestone !== "completed") {
                      return <p className="flex items-center gap-2 rounded-2xl bg-leaf-50 p-3 text-sm font-semibold text-leaf-700"><Icon name="check" className="h-4 w-4" /> Already on your profile.</p>;
                    }
                    return <SkillCard skill={all.find((x) => x.uri === s.uri) ?? { ...s, resources: [] }} status={milestone ?? "not_started"}
                                      celebrate={celebration?.uri === s.uri} onSet={(st) => setTo(s.uri, s.label, st)} hideTitle />;
                  }} />
      )}

      {view === "map" && rm && career && (mapNodes.length > 0) && (
        <div className="mb-10">
          <SkillMap key={occ} career={career.display_name} nodes={mapNodes} focus={params.get("skill")}
                    celebrate={celebration} onSet={(uri, label, st) => setTo(uri, label, st)} />
        </div>
      )}

      {pendingDone && (
        <>
          <div aria-hidden="true" onClick={closeDoneConfirmation} className="fixed inset-0 z-[44] bg-ink/20 sm:hidden" />
          <div role="alertdialog" aria-modal="true" aria-labelledby={confirmTitleId} aria-describedby={confirmDescriptionId}
               onKeyDown={(e) => {
                 if (e.key === "Escape") { e.preventDefault(); closeDoneConfirmation(); }
                 if (e.key === "Tab") {
                   const first = notYetRef.current;
                   const last = confirmRef.current;
                   if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
                   else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
                 }
               }}
               className="fixed inset-x-4 bottom-24 z-[45] mx-auto max-w-lg rounded-2xl border border-ink/10 bg-white p-4 shadow-xl sm:bottom-8">
            <p id={confirmTitleId} className="font-semibold">Mark {pendingDone.label} as done?</p>
            <p id={confirmDescriptionId} className="mt-1 text-sm text-ink/65">It'll be added to My skills as self-reported and count toward your career match. You can undo it any time.</p>
            <div className="mt-3 flex justify-end gap-2">
              <button ref={notYetRef} className="btn-ghost" onClick={closeDoneConfirmation}>Not yet</button>
              <button ref={confirmRef} className="btn" onClick={() => setTo(pendingDone.uri, pendingDone.label, "completed", true)}>Yes, I've learned it</button>
            </div>
          </div>
        </>
      )}

      {view === "list" && rm && !rm.ordered_by_prerequisites && rm.steps.length > 0 && (
        <p className="mb-6 flex items-start gap-2 rounded-2xl bg-sun-50 p-4 text-sm text-sun-700">
          <Icon name="flag" className="mt-0.5 h-4 w-4 shrink-0" />
          None of these skills depend on each other, so you can learn them in any order.
        </p>
      )}

      {/* The trail */}
      {view === "list" && <ol className="relative">
        {rm?.steps.map((step, i) => {
          const stepDone = step.filter((s) => status[s.uri] === "completed").length;
          const complete = stepDone === step.length;
          const last = i === rm.steps.length - 1;
          return (
            <li key={i} className="relative grid grid-cols-[44px_1fr] gap-4 pb-10 sm:grid-cols-[56px_1fr] sm:gap-6">
              {!last && <span aria-hidden className={`absolute top-12 bottom-0 left-[21px] w-0 border-l-[3px] border-dashed sm:left-[27px] ${complete ? "border-leaf-500" : "border-ink/15"}`} />}
              {stepCheer === i && complete && <span className="absolute top-0 left-0 h-14 w-14"><Confetti pieces={28} /></span>}
              <span className={`relative z-10 grid h-11 w-11 place-items-center rounded-full font-display text-lg font-bold ring-[6px] ring-paper sm:h-14 sm:w-14 sm:text-xl
                               ${complete ? "bg-leaf-500 text-white" : stepDone ? "bg-sun-400 text-ink" : "bg-ink text-white"}`}>
                {complete ? <Icon name="check" className="h-6 w-6 animate-pop" /> : i + 1}
              </span>
              <div className="min-w-0">
                <div className="mb-3 flex items-baseline gap-3 pt-2 sm:pt-3">
                  <h3 className="font-display text-xl font-bold">{rm.ordered_by_prerequisites ? `Step ${i + 1}` : "Skills to learn"}</h3>
                  <span className="text-sm text-ink/50">{complete ? "Complete" : `${stepDone} of ${step.length} done`}</span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {step.map((s) => (
                    <SkillCard key={s.uri} skill={s} status={status[s.uri] ?? "not_started"} celebrate={celebration?.uri === s.uri}
                               onSet={(st) => setTo(s.uri, s.label, st)} />
                  ))}
                </div>
              </div>
            </li>
          );
        })}
        {rm && rm.steps.length > 0 && (
          <li className="grid grid-cols-[44px_1fr] items-center gap-4 sm:grid-cols-[56px_1fr] sm:gap-6">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-sun-400 text-ink ring-[6px] ring-paper sm:h-14 sm:w-14"><Icon name="flag" /></span>
            <div>
              <p className="font-display text-lg font-bold">{all.every((s) => status[s.uri] === "completed") ? "You've covered every core skill on this list" : `Finish line: every core skill for ${career?.display_name ?? "this career"}`}</p>
              {all.every((s) => status[s.uri] === "completed") && <p className="mt-1 text-sm text-ink/55">Next: build a project that uses them, or look for an internship. Projects and experience matter to employers as much as skills.</p>}
            </div>
          </li>
        )}
      </ol>}

      {view === "list" && completedUris.length > 0 && (
        <details className="card mt-6 p-4">
          <summary className="cursor-pointer font-display font-bold">Done ({completedUris.length})</summary>
          <ul className="mt-3 space-y-2">
            {completedUris.map((uri) => (
              <li key={uri} className="flex items-center justify-between gap-3 rounded-xl bg-leaf-50 px-3 py-2">
                <span className="font-medium">{skillLabels.get(uri) ?? all.find((s) => s.uri === uri)?.label ?? "Skill (name unavailable)"}</span>
                <button className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => setTo(uri, skillLabels.get(uri) ?? all.find((s) => s.uri === uri)?.label ?? "Skill (name unavailable)", "in_progress")}>Mark not done</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {rm && rm.steps.length === 0 && view !== "road" && (
        <div className="card flex flex-col items-center gap-3 py-12 text-center">
          <span className="grid h-16 w-16 animate-pop place-items-center rounded-full bg-sun-400"><Icon name="flag" className="h-7 w-7" /></span>
          <p className="display text-2xl">You've covered every {optional ? "core and nice-to-have skill" : "core skill"} on this list for {career?.display_name ?? "this career"}.</p>
          <p className="muted">{optional ? "Pick another career to explore, or put these skills to work in a project." : "Turn on nice-to-have skills to keep growing, or pick another career."}</p>
        </div>
      )}
      {careersError ? <LoadError message={careersError} onRetry={loadCareers} retrying={careersLoading} /> : careersLoading ? <div className="space-y-4" aria-label="Loading careers">{[0, 1].map((i) => <div key={i} className="h-20 animate-pulse rounded-3xl bg-ink/5" />)}</div>
        : rmError ? <LoadError message={rmError} onRetry={() => load(true)} retrying={rmLoading} />
        : !rm && rmLoading && <div className="space-y-4">{[0, 1].map((i) => <div key={i} className="h-48 animate-pulse rounded-3xl bg-ink/5" />)}</div>}
    </>
  );
}

function SkillCard({ skill, status, celebrate, onSet, hideTitle = false }: {
  skill: Step[number]; status: Status; celebrate: boolean; onSet: (s: Status) => void; hideTitle?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const res = showAll ? skill.resources : skill.resources.slice(0, 2);
  const tone = status === "completed" ? "border-leaf-500/40 bg-leaf-50" : status === "in_progress" ? "border-sun-400 bg-white shadow-[inset_4px_0_0_#f5b82e]" : "border-ink/10 bg-white";
  return (
    <div className={`relative rounded-2xl border p-4 transition ${tone} ${celebrate && status === "completed" ? "animate-pop" : ""}`}>
      {celebrate && status === "completed" && <Confetti />}
      {!hideTitle && <div className="mb-3 flex items-start justify-between gap-3">
        <p className={`font-semibold ${status === "completed" ? "text-leaf-700" : ""}`}>
          {status === "completed" && <Icon name="check" className="mr-1 -mt-0.5 inline h-4 w-4" />}{skill.label}
        </p>
      </div>}

      <div className="grid grid-cols-3 gap-1 rounded-full bg-ink/5 p-1" role="group" aria-label={`Progress for ${skill.label}`}>
        {STATES.map((st) => {
          const on = st.id === status;
          const onCls = st.id === "completed" ? "bg-leaf-500 text-white" : st.id === "in_progress" ? "bg-sun-400 text-ink" : "bg-white text-ink shadow-sm";
          return (
            <button key={st.id} aria-pressed={on} onClick={() => onSet(st.id)}
                    className={`rounded-full py-1.5 text-xs font-semibold transition pointer-coarse:py-2.5 pointer-coarse:text-sm ${on ? onCls : "text-ink/50 hover:text-ink"}`}>{st.label}</button>
          );
        })}
      </div>

      {skill.resources.length > 0 && (
        <ul className="mt-3 space-y-1">
          {res.map((r) => (
            <li key={r.url}>
              <a href={r.url} target="_blank" rel="noreferrer"
                 className="group flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm transition hover:bg-brand-50">
                <Icon name="external" className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                <span className="min-w-0 flex-1 truncate"><span className="font-medium text-brand-700 group-hover:underline">{r.title}</span>
                  <span className="text-ink/45"> by {r.provider}</span></span>
                {r.is_local && <span className="shrink-0 rounded-full bg-sun-100 px-2 py-0.5 text-[10px] font-bold text-sun-700">Sri Lanka</span>}
                <span className="shrink-0 text-[11px] font-semibold text-ink/45">{r.cost_lkr ? `Rs. ${r.cost_lkr.toLocaleString("en-LK")}` : r.cost_lkr === 0 ? "Free" : ""}</span>
              </a>
            </li>
          ))}
          {skill.resources.length > 2 && (
            <li><button className="px-2 text-xs font-semibold text-brand-600 hover:underline" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `${skill.resources.length - 2} more resources`}</button></li>
          )}
          <li><SuggestResource skillUri={skill.uri} label={skill.label} buttonText="Suggest another" /></li>
        </ul>
      )}
      {skill.resources.length === 0 && <SuggestResource skillUri={skill.uri} label={skill.label} />}
    </div>
  );
}
