import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs, Skill } from "../api";
import EvidenceImport from "../components/EvidenceImport";
import { Confetti, EvidenceBadge, Icon, LoadError, Ring, SKILL_GROUPS, usePrefs, SkillGroup, greeting, groupOf, levelFor, pointsFor, useToast } from "../ui";

type ProfileSkill = { skill_uri: string; label: string; source: string; origin?: string; evidence_text?: string | null; confirmed: boolean };
type Profile = { email: string; full_name: string | null; github_username: string | null; postal_code: string | null;
  research_consent: boolean; target_occupation_uri: string | null; skills: ProfileSkill[] };
type Match = { occupation_uri: string; display_name: string; essential_coverage: number; missing_essential: number };

const SOURCES: Record<string, { label: string; dot: string; bar: string }> = {
  github: { label: "GitHub", dot: "bg-ink", bar: "bg-ink" },
  linkedin: { label: "LinkedIn", dot: "bg-sky-500", bar: "bg-sky-500" },
  certificate: { label: "Certificate", dot: "bg-sun-400", bar: "bg-sun-400" },
  manual: { label: "Added by me", dot: "bg-brand-400", bar: "bg-brand-400" },
};
const src = (s: string) => SOURCES[s] ?? SOURCES.manual;

export default function ProfilePage() {
  const toast = useToast();
  const [p, setP] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [roadmapDone, setRoadmapDone] = useState(0);
  const [sessionsDone, setSessionsDone] = useState(0);
  const [progressReady, setProgressReady] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Skill[]>([]);
  const [active, setActive] = useState(0);
  const [hitsOpen, setHitsOpen] = useState(false);
  const [searchAnnouncement, setSearchAnnouncement] = useState("");
  const searchId = useId();
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const listboxId = `skill-listbox-${searchId}`;
  const optionId = (index: number) => `skill-hit-${searchId}-${index}`;
  const [filter, setFilter] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [quest, setQuest] = useState({ sessions: false, started: false });
  const [levelUp, setLevelUp] = useState(0);
  const [prefs] = usePrefs();
  const lastLevel = useRef<number | null>(null);

  const load = async (initial = false) => {
    setLoadError("");
    if (!p) setLoading(true);
    const profileLoad = api<Profile>("/profile").then(async (prof) => {
      setP(prof);
      if (!prof.target_occupation_uri) {
        setRoadmapDone(0);
        setQuest((q) => ({ ...q, started: false }));
        return;
      }
      const milestones = await api<Record<string, string>>("/profile/milestones" + qs({ occupation_uri: prof.target_occupation_uri })).catch(() => ({}));
      setRoadmapDone(Object.values(milestones).filter((value) => value === "completed").length);
      setQuest((q) => ({ ...q, started: Object.values(milestones).some((v) => v !== "not_started") }));
    }).catch((e: unknown) => {
      const message = (e as Error).message;
      if (p) toast(message, "error");
      else setLoadError(message);
    });
    const sessionsLoad = api<{ status: string }[]>("/marketplace/requests").then((r) => {
      setSessionsDone(r.filter((session) => session.status === "completed").length);
      setQuest((q) => ({ ...q, sessions: r.length > 0 }));
    }).catch(() => {});
    const matchesLoad = api<Match[]>("/careers/compare").then(setMatches).catch(() => {});
    await Promise.all([profileLoad, sessionsLoad, matchesLoad]);
    if (initial) setProgressReady(true);
    setLoading(false);
  };
  useEffect(() => { void load(true); }, []);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2500);
    return () => clearTimeout(t);
  }, [fresh]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); setHitsOpen(false); setSearchAnnouncement(""); return; }
    const t = setTimeout(() => api<Skill[]>("/skills/search" + qs({ q })).then((h) => {
      setHits(h); setActive(-1); setHitsOpen(true);
      setSearchAnnouncement(h.length ? `${h.length} suggestions` : "No matching skills");
    }).catch(() => { setHits([]); setHitsOpen(false); setSearchAnnouncement("Couldn't load suggestions"); }), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!hitsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !searchWrapRef.current?.contains(event.target)) setHitsOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [hitsOpen]);

  const evidenceSkills = p ? new Set(p.skills.filter((s) => ["github", "linkedin", "certificate"].includes(s.source)).map((s) => s.skill_uri)).size : 0;
  const pointBreakdown = pointsFor({ evidenceSkills, roadmapDone, sessionsDone, hasGoal: !!p?.target_occupation_uri });
  // Celebrate when points cross into a new level after the initial data has loaded.
  useEffect(() => {
    if (!progressReady || !p) return;
    const lv = levelFor(pointBreakdown.total);
    if (lastLevel.current !== null && lv.index > lastLevel.current) {
      setLevelUp(Date.now());
      toast(`Level up! You're now ${/^[aeiou]/i.test(lv.name) ? "an" : "a"} ${lv.name}`);
    }
    lastLevel.current = lv.index;
  }, [progressReady, p, pointBreakdown.total]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p && loading) return <ProfileSkeleton />;
  if (!p) return <LoadError message={loadError} onRetry={() => void load(true)} retrying={loading} />;
  const top = matches[0] ?? null;
  const notifyAdded = async (label: string, before: Match[]) => {
    try {
      const after = await api<Match[]>("/careers/compare");
      setMatches(after);
      const rises = after.map((match) => {
        const previous = before.find((item) => item.occupation_uri === match.occupation_uri)?.essential_coverage ?? 0;
        return { name: match.display_name, delta: match.essential_coverage - previous };
      }).filter((item) => item.delta > 0).sort((a, b) => b.delta - a.delta);
      if (!rises.length) {
        toast(`Added ${label}. It's not a core skill for any career here, but it's still yours.`);
      } else {
        const first = rises[0];
        const amount = Math.round(first.delta * 100);
        toast(`Added ${label}. ${first.name} +${amount}%${rises.length > 1 ? `, and ${rises.length - 1} more` : ""}`);
      }
    } catch {
      toast(`Added ${label}`);
    }
  };
  const addSkill = (s: Skill) => {
    const before = matches;
    return api("/profile/skills", { method: "POST", json: { skill_uri: s.uri } })
      .then(() => { setFresh(s.uri); load(); void notifyAdded(s.label, before); }).catch((e) => toast(e.message, "error"));
  };
  // Removing keeps a copy of where the skill came from, so Undo puts it back exactly as it was.
  const remove = (uri: string, label: string) => {
    const sources = p.skills.filter((s) => s.skill_uri === uri).map((s) => s.source);
    return api("/profile/skills" + qs({ skill_uri: uri }), { method: "DELETE" }).then(() => {
      load();
      toast(`Removed ${label}`, "info", { label: "Undo", run: () => {
        const before = matches;
        api("/profile/skills/confirm-many", { method: "POST", json: { items: sources.map((source) => ({ skill_uri: uri, source })) } })
          .then(() => { setFresh(uri); load(); void notifyAdded(label, before); }).catch((e) => toast(e.message, "error"));
      } });
    }).catch((e) => toast(e.message, "error"));
  };

  // One chip per skill, listing every source it came from (a skill can be both on GitHub and a certificate).
  const bySkill = new Map<string, { label: string; sources: string[]; roadmap: boolean }>();
  for (const s of p.skills) {
    const e = bySkill.get(s.skill_uri) ?? { label: s.label, sources: [], roadmap: false };
    if (!e.sources.includes(s.source)) e.sources.push(s.source);
    if (s.origin === "roadmap") e.roadmap = true;
    bySkill.set(s.skill_uri, e);
  }
  const have = new Set(bySkill.keys());

  const counts: Record<string, number> = {};
  for (const [, s] of bySkill) for (const so of s.sources) counts[so in SOURCES ? so : "manual"] = (counts[so in SOURCES ? so : "manual"] ?? 0) + 1;
  const totalTags = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  const shown = [...bySkill].filter(([, s]) => !filter || s.sources.some((x) => (x in SOURCES ? x : "manual") === filter))
    .sort((a, b) => a[1].label.localeCompare(b[1].label));

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { setHitsOpen(false); return; }
    if (e.key === "ArrowDown") {
      if (q.trim().length >= 2 && hits.length) {
        e.preventDefault(); setHitsOpen(true); setActive((a) => Math.min(a + 1, hits.length - 1));
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (q.trim().length >= 2 && hits.length) {
        e.preventDefault(); setHitsOpen(true); setActive((a) => a < 0 ? hits.length - 1 : Math.max(a - 1, 0));
      }
      return;
    }
    if (e.key === "Enter" && hitsOpen) {
      const h = hits[active];
      if (h) {
        e.preventDefault();
        if (have.has(h.uri)) setSearchAnnouncement(`${h.label} is already in your collection`);
        else { addSkill(h); setQ(""); setHitsOpen(false); }
      }
    }
  }

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-xl">
          <p className="font-semibold text-brand-600">{greeting()}{p.full_name ? `, ${p.full_name.split(" ")[0]}` : ""}!</p>
          <h1 className="display mt-1 text-3xl sm:text-4xl">Here's what you can already do</h1>
          <p className="mt-2 text-base text-ink/60">Add what you know. Skills that a career needs raise your match for it, and everything else still belongs in your collection. There are no wrong answers here.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <LevelCard total={pointBreakdown.total} parts={pointBreakdown.parts} evidenceSkills={evidenceSkills}
                     roadmapDone={roadmapDone} sessionsDone={sessionsDone} hasGoal={!!p.target_occupation_uri}
                     burst={levelUp} />
          {top && (
            <Link to="/careers" className="group flex items-center gap-3 rounded-2xl bg-ink p-3 pr-5 text-white transition hover:bg-brand-800">
              <Ring value={top.essential_coverage} size={52} stroke={5} tone="sun">
                <span className="text-xs font-bold">{Math.round(top.essential_coverage * 100)}%</span>
              </Ring>
              <span>
                <span className="block text-xs text-white/60">Your closest career</span>
                <span className="flex items-center gap-1 font-display text-lg font-bold">{top.display_name}
                  <Icon name="chevron" className="h-4 w-4 transition group-hover:translate-x-0.5" /></span>
              </span>
            </Link>
          )}
        </div>
      </div>

      {prefs.checklist && <Quest steps={[
        { done: have.size >= 5, title: "Add 5 skills", hint: `${Math.min(have.size, 5)} of 5 so far. Try importing them from GitHub.`, to: null, onClick: jumpToImport },
        { done: !!p.target_occupation_uri, title: "Pick a goal career", hint: "Open Careers and press the star on one that sounds fun. You can change it any time.", to: "/careers" },
        { done: quest.started, title: "Start learning one skill", hint: "On your roadmap, set any skill to Learning.", to: "/roadmap" },
        { done: quest.sessions, title: "Join a peer session", hint: "Request a session from a senior, or offer to teach something.", to: "/marketplace" },
      ]} />}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
        <section className="card min-w-0 space-y-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="h1">Your collection</h2>
            <span className="font-display text-3xl font-bold text-brand-600">{have.size}<span className="ml-1 text-sm font-semibold text-ink/40">skills</span></span>
          </div>

          {have.size > 0 && (
            <div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-paper">
                {Object.entries(counts).map(([k, n]) => (
                  <div key={k} className={`${src(k).bar} transition-all duration-700`} style={{ width: `${(n / totalTags) * 100}%` }} />
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by where the skill came from">
                <button className="pill" aria-pressed={!filter} onClick={() => setFilter(null)}>All</button>
                {Object.entries(counts).map(([k, n]) => (
                  <button key={k} className="pill" aria-pressed={filter === k} onClick={() => setFilter(filter === k ? null : k)}>
                    <span className={`h-2 w-2 rounded-full ${src(k).dot}`} />{src(k).label}<span className="opacity-60">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={searchWrapRef} className="relative">
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink/40" />
            <input className="input pl-10" placeholder="Add a skill, e.g. Python, Figma, SQL" value={q} onKeyDown={onKey}
                   role="combobox" aria-label="Add a skill" aria-expanded={hitsOpen && hits.length > 0}
                   aria-controls={listboxId} aria-autocomplete="list"
                   aria-activedescendant={hitsOpen && hits[active] ? optionId(active) : undefined}
                   onBlur={() => { window.setTimeout(() => setHitsOpen(false), 0); }}
                   onChange={(e) => { setQ(e.target.value); setHitsOpen(false); }} />
            <ul id={listboxId} role="listbox" hidden={!hitsOpen || hits.length === 0}
                className="absolute z-20 mt-2 max-h-72 w-full animate-pop overflow-auto rounded-2xl border border-ink/10 bg-white p-1.5 shadow-xl">
                {hits.map((h, i) => {
                  const owned = have.has(h.uri);
                  return (
                    <li id={optionId(i)} key={h.uri} role="option" aria-selected={i === active} aria-posinset={i + 1} aria-setsize={hits.length}
                        aria-disabled={owned || undefined} onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActive(i)} onClick={() => {
                          if (owned) return;
                          addSkill(h); setQ(""); setHitsOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${i === active ? "bg-brand-50" : ""} ${owned ? "text-ink/35" : "cursor-pointer"}`}>
                      {h.label}
                      {owned ? <span className="text-xs">already yours</span> : <Icon name="plus" className="h-4 w-4 text-brand-600" />}
                    </li>
                  );
                })}
            </ul>
            <span className="sr-only" aria-live="polite" aria-atomic="true">{searchAnnouncement}</span>
          </div>

          {have.size > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SKILL_GROUPS.map((g) => {
                const items = shown.filter(([, s]) => groupOf(s.label).id === g.id);
                if (!items.length) return null;
                return (
                  <Shelf key={g.id} group={g} items={items} total={have.size} fresh={fresh}
                         onRemove={(uri, label) => remove(uri, label)} />
                );
              })}
              {!shown.length && <p className="muted sm:col-span-2">No skills from this source yet.</p>}
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-dashed border-ink/12 p-8 text-center">
              <p className="font-display text-lg font-bold">Start your collection</p>
              <p className="muted mt-1">Search for a skill above, or <a href="#evidence-import" onClick={jumpToImport} className="font-semibold text-brand-700 underline">import them from GitHub</a>. It takes a few seconds.</p>
            </div>
          )}
        </section>

        {/* TODO: summarize match changes when EvidenceImport adds several skills at once. */}
        <div id="evidence-import" tabIndex={-1} aria-label="Import skills from your evidence" className="scroll-mt-24 rounded-3xl outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500"><EvidenceImport have={have} githubUsername={p.github_username} onChanged={() => { void load(); }} /></div>
      </div>
    </>
  );
}

function LevelCard({ total, parts, evidenceSkills, roadmapDone, sessionsDone, hasGoal, burst }: {
  total: number; parts: { label: string; points: number }[]; evidenceSkills: number; roadmapDone: number;
  sessionsDone: number; hasGoal: boolean; burst: number;
}) {
  const [open, setOpen] = useState(false);
  const [popoverAlign, setPopoverAlign] = useState<"left" | "right">("right");
  const popoverId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const lv = levelFor(total);
  const formulas = [`${evidenceSkills} × 10 = ${parts[0].points}`, `${roadmapDone} × 4 = ${parts[1].points}`,
    `${sessionsDone} × 15 = ${parts[2].points}`, hasGoal ? "5" : "0"];
  useEffect(() => {
    if (!open) return;
    const position = () => {
      const rect = cardRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 32);
      setPopoverAlign(rect.left + width <= window.innerWidth - 16 ? "left" : "right");
    };
    const closeOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (!cardRef.current?.contains(target) && !popoverRef.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    position();
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("touchstart", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("touchstart", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", position);
    };
  }, [open]);
  return (
    <div ref={cardRef} className="relative min-w-[16rem] rounded-2xl border border-sun-300 bg-sun-50 p-3 pr-5">
      {burst > 0 && <Confetti key={burst} />}
      <button ref={buttonRef} type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls={popoverId}
              className="flex w-full items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-brand-600">
        <span key={lv.index} className="grid h-[52px] w-[52px] shrink-0 animate-pop place-items-center rounded-2xl bg-sun-400 font-display text-xl font-extrabold text-ink">{lv.index}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-sun-700">Level {lv.index} · {total} points</span>
          <span className="block font-display text-lg font-bold leading-tight">{lv.name}</span>
          {lv.next ? <span className="mt-1 block">
            <span className="block h-1.5 overflow-hidden rounded-full bg-sun-200"><span className="block h-full rounded-full bg-sun-500 transition-all duration-700" style={{ width: `${lv.progress * 100}%` }} /></span>
            <span className="mt-0.5 block text-[11px] text-ink/55">{lv.toNext} points to {lv.next.name}</span>
          </span> : <span className="text-[11px] text-ink/55">Top level reached</span>}
        </span>
      </button>
      {total === 0 && <a href="#evidence-import" className="mt-2 block text-xs font-semibold text-brand-700 underline">Import a skill from GitHub to earn your first points</a>}
      {open && <div ref={popoverRef} id={popoverId} role="dialog" aria-label="How you earn points" className={`absolute top-full ${popoverAlign === "left" ? "left-0" : "right-0"} z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-ink/10 bg-white p-4 text-sm shadow-xl`}>
        <p className="mb-2 font-semibold">How you earn points</p>
        <ul className="space-y-1.5">
          {parts.map((part, index) => <li key={part.label} className="flex justify-between gap-3"><span>{part.label}:</span><span className="shrink-0 font-medium">{formulas[index]}</span></li>)}
        </ul>
        <p className="mt-3 text-xs text-ink/50">Skills you type in yourself don't earn points, but they still count toward your career match.</p>
        <p className="mt-2 border-t border-ink/10 pt-2 text-right font-bold">Total: {total} points</p>
      </div>}
    </div>
  );
}

/** A short first-week checklist. It reads real progress, and folds away once everything is done. */
/** Jump to the GitHub import panel, which sits beside the skills list on wide screens and below it on narrow ones.
    Scrolls (instantly under reduced motion), clears the sticky header via scroll-mt-24 on the panel wrapper,
    and moves keyboard focus into the panel so the next Tab continues inside it. */
function jumpToImport(e?: React.MouseEvent) {
  const panel = document.getElementById("evidence-import");
  if (!panel) return;
  e?.preventDefault();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  panel.focus({ preventScroll: true });
}

function Quest({ steps }: { steps: { done: boolean; title: string; hint: string; to: string | null; onClick?: (e: React.MouseEvent) => void }[] }) {
  const done = steps.filter((s) => s.done).length;
  const [open, setOpen] = useState(true);
  if (done === steps.length) {
    return (
      <div className="mb-6 flex items-center gap-3 rounded-3xl bg-leaf-50 p-4 text-sm font-semibold text-leaf-700">
        <Icon name="trophy" className="h-5 w-5" /> First week complete. You've tried everything SkillPath does.
      </div>
    );
  }
  return (
    <section className="mb-6 overflow-hidden rounded-3xl bg-brand-700 text-white">
      <button className="flex w-full items-center gap-4 p-5 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Ring value={done / steps.length} size={48} stroke={5} tone="sun"><span className="text-xs font-bold">{done}/{steps.length}</span></Ring>
        <span className="flex-1">
          <span className="block font-display text-xl font-bold">Your first week on SkillPath</span>
          <span className="text-sm text-white/70">Four small steps. Most take under a minute.</span>
        </span>
        <Icon name="chevron" className={`h-5 w-5 transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ol className="grid gap-2 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => {
            const body = (
              <>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-display font-bold
                                 ${s.done ? "bg-sun-400 text-ink" : "border-2 border-white/30 text-white/80"}`}>
                  {s.done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block font-semibold ${s.done ? "text-white/60 line-through decoration-sun-400 decoration-2" : ""}`}>{s.title}</span>
                  {!s.done && <span className="mt-0.5 block text-xs text-white/70">{s.hint}</span>}
                </span>
              </>
            );
            const cls = `flex h-full items-start gap-3 rounded-2xl p-3 transition ${s.done ? "bg-white/5" : "bg-white/10 hover:bg-white/15"}`;
            return (
              <li key={s.title}>
                {s.done ? <div className={cls}>{body}</div>
                  : s.to ? <Link to={s.to} className={cls}>{body}</Link>
                  : s.onClick ? <button type="button" onClick={s.onClick} className={`${cls} w-full text-left`}>{body}</button>
                  : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** One category of skills: a compact card that shows a few skills and opens to show all of them. */
function Shelf({ group, items, total, fresh, onRemove }: {
  group: SkillGroup; items: [string, { label: string; sources: string[]; roadmap: boolean }][]; total: number; fresh: string | null;
  onRemove: (uri: string, label: string) => void;
}) {
  const PREVIEW = 4;
  const hasFresh = items.some(([uri]) => uri === fresh);
  const [open, setOpen] = useState(false);
  const expanded = open || hasFresh || items.length <= PREVIEW + 1;
  const list = expanded ? items : items.slice(0, PREVIEW);
  return (
    <div className={`flex flex-col rounded-2xl border border-ink/8 bg-white p-4 transition ${open ? "sm:col-span-2" : ""} ${hasFresh ? "border-sun-400" : ""}`}>
      <div className="flex items-center gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${group.tint}`}><Icon name={group.icon} className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{group.name}</p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper">
            <div className={`h-full rounded-full ${group.bar} transition-all duration-700`} style={{ width: `${(items.length / total) * 100}%` }} />
          </div>
        </div>
        <span className="font-display text-2xl font-bold">{items.length}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {list.map(([uri, s]) => (
          <span key={uri} className={`group/chip inline-flex items-center gap-1.5 rounded-full bg-paper py-1 pr-1 pl-2.5 text-[13px] font-medium
                                      ${fresh === uri ? "animate-pop bg-sun-100" : ""}`}>
            <span className="flex -space-x-0.5" title={s.sources.map((x) => src(x).label).join(", ")}>
              {s.sources.map((x) => <span key={x} className={`h-1.5 w-1.5 rounded-full ring-1 ring-paper ${src(x).dot}`} />)}
            </span>
            {s.label.replace(/ \(computer programming\)$/, "")}
            <EvidenceBadge sources={s.sources} iconOnly />
            {s.roadmap && !s.sources.some((source) => ["github", "linkedin", "certificate"].includes(source)) &&
              <span title="You marked this done on your roadmap. Import a certificate or GitHub project to back it up." className="text-[10px] font-medium text-ink/45">Self-reported</span>}
            <button aria-label={`Remove ${s.label}`} onClick={() => onRemove(uri, s.label)}
                    className="hit-44 grid h-5 w-5 place-items-center rounded-full text-ink/25 transition hover:bg-hib-50 hover:text-hib-500 group-hover/chip:text-ink/50 pointer-coarse:text-ink/55">
              <Icon name="x" className="h-3 w-3" />
            </button>
          </span>
        ))}
        {!expanded && (
          <button className="rounded-full px-2.5 py-1 text-[13px] font-semibold text-brand-600 hover:bg-brand-50" onClick={() => setOpen(true)}>
            +{items.length - PREVIEW} more
          </button>
        )}
        {open && !hasFresh && items.length > PREVIEW + 1 && (
          <button className="rounded-full px-2.5 py-1 text-[13px] font-semibold text-ink/50 hover:bg-paper" onClick={() => setOpen(false)}>Show less</button>
        )}
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-10 w-56 animate-pulse rounded-xl bg-ink/8" />
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => <div key={i} className="h-80 animate-pulse rounded-3xl bg-ink/5" />)}
      </div>
    </div>
  );
}
