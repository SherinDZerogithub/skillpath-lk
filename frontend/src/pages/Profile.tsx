import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs, Skill } from "../api";
import EvidenceImport from "../components/EvidenceImport";
import { Confetti, Icon, Ring, SKILL_GROUPS, usePrefs, SkillGroup, greeting, groupOf, levelFor, useToast } from "../ui";

type ProfileSkill = { skill_uri: string; label: string; source: string; confirmed: boolean };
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
  const [top, setTop] = useState<Match | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Skill[]>([]);
  const [active, setActive] = useState(0);
  const [filter, setFilter] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [quest, setQuest] = useState({ sessions: false, started: false });
  const [levelUp, setLevelUp] = useState(0);
  const [prefs] = usePrefs();
  const lastLevel = useRef<number | null>(null);

  const load = () => {
    api<Profile>("/profile").then((prof) => {
      setP(prof);
      if (prof.target_occupation_uri) {
        api<Record<string, string>>("/profile/milestones" + qs({ occupation_uri: prof.target_occupation_uri }))
          .then((m) => setQuest((q) => ({ ...q, started: Object.values(m).some((v) => v !== "not_started") }))).catch(() => {});
      }
    });
    api<Match[]>("/careers/compare").then((r) => setTop(r[0] ?? null)).catch(() => {});
    api<unknown[]>("/marketplace/requests").then((r) => setQuest((q) => ({ ...q, sessions: r.length > 0 }))).catch(() => {});
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 2500);
    return () => clearTimeout(t);
  }, [fresh]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<Skill[]>("/skills/search" + qs({ q })).then((h) => { setHits(h); setActive(0); }).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  // Celebrate when adding skills crosses into a new level (not on first load).
  const skillCount = p ? new Set(p.skills.map((s) => s.skill_uri)).size : null;
  useEffect(() => {
    if (skillCount === null) return;
    const lv = levelFor(skillCount);
    if (lastLevel.current !== null && lv.index > lastLevel.current) {
      setLevelUp(Date.now());
      toast(`Level up! You're now ${/^[aeiou]/i.test(lv.name) ? "an" : "a"} ${lv.name}`);
    }
    lastLevel.current = lv.index;
  }, [skillCount]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return <ProfileSkeleton />;
  const addSkill = (s: Skill) => api("/profile/skills", { method: "POST", json: { skill_uri: s.uri } })
    .then(() => { toast(`Added ${s.label}`); setFresh(s.uri); load(); }).catch((e) => toast(e.message, "error"));
  // Removing keeps a copy of where the skill came from, so Undo puts it back exactly as it was.
  const remove = (uri: string, label: string) => {
    const sources = p.skills.filter((s) => s.skill_uri === uri).map((s) => s.source);
    return api("/profile/skills" + qs({ skill_uri: uri }), { method: "DELETE" }).then(() => {
      load();
      toast(`Removed ${label}`, "info", { label: "Undo", run: () => {
        api("/profile/skills/confirm-many", { method: "POST", json: { items: sources.map((source) => ({ skill_uri: uri, source })) } })
          .then(() => { setFresh(uri); load(); toast(`${label} is back`); }).catch((e) => toast(e.message, "error"));
      } });
    }).catch((e) => toast(e.message, "error"));
  };

  // One chip per skill, listing every source it came from (a skill can be both on GitHub and a certificate).
  const bySkill = new Map<string, { label: string; sources: string[] }>();
  for (const s of p.skills) {
    const e = bySkill.get(s.skill_uri) ?? { label: s.label, sources: [] };
    if (!e.sources.includes(s.source)) e.sources.push(s.source);
    bySkill.set(s.skill_uri, e);
  }
  const have = new Set(bySkill.keys());

  const counts: Record<string, number> = {};
  for (const [, s] of bySkill) for (const so of s.sources) counts[so in SOURCES ? so : "manual"] = (counts[so in SOURCES ? so : "manual"] ?? 0) + 1;
  const totalTags = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  const shown = [...bySkill].filter(([, s]) => !filter || s.sources.some((x) => (x in SOURCES ? x : "manual") === filter))
    .sort((a, b) => a[1].label.localeCompare(b[1].label));

  function onKey(e: React.KeyboardEvent) {
    if (!hits.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Escape") setHits([]);
    if (e.key === "Enter") { e.preventDefault(); const h = hits[active]; if (h && !have.has(h.uri)) { addSkill(h); setQ(""); } }
  }

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-xl">
          <p className="font-semibold text-brand-600">{greeting()}{p.full_name ? `, ${p.full_name.split(" ")[0]}` : ""}!</p>
          <h1 className="display mt-1 text-3xl sm:text-4xl">Here's everything you can already do</h1>
          <p className="mt-2 text-base text-ink/60">Every skill you add moves your career matches forward. There are no wrong answers here.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <LevelCard count={have.size} burst={levelUp} />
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
        { done: have.size >= 5, title: "Add 5 skills", hint: `${Math.min(have.size, 5)} of 5 so far. Try scanning your GitHub on the right.`, to: null },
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

          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink/40" />
            <input className="input pl-10" placeholder="Add a skill, e.g. Python, Figma, SQL" value={q} onKeyDown={onKey}
                   role="combobox" aria-expanded={hits.length > 0} aria-controls="skill-hits" aria-autocomplete="list"
                   onChange={(e) => setQ(e.target.value)} />
            {hits.length > 0 && (
              <ul id="skill-hits" role="listbox" className="absolute z-20 mt-2 max-h-72 w-full animate-pop overflow-auto rounded-2xl border border-ink/10 bg-white p-1.5 shadow-xl">
                {hits.map((h, i) => {
                  const owned = have.has(h.uri);
                  return (
                    <li key={h.uri} role="option" aria-selected={i === active}>
                      <button disabled={owned} onMouseEnter={() => setActive(i)} onClick={() => { addSkill(h); setQ(""); }}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${i === active ? "bg-brand-50" : ""} disabled:text-ink/35`}>
                        {h.label}
                        {owned ? <span className="text-xs">already yours</span> : <Icon name="plus" className="h-4 w-4 text-brand-600" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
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
              <p className="muted mt-1">Search for a skill above, or scan your GitHub on the right. It takes a few seconds.</p>
            </div>
          )}
          <Link to="/settings#privacy" className="flex items-center gap-3 rounded-2xl bg-paper p-4 text-sm transition hover:bg-brand-50">
            <Icon name="gear" className="h-5 w-5 text-brand-600" />
            <span className="flex-1"><b>Postal code, research consent and your profile</b> now live in Settings.</span>
            <Icon name="chevron" className="h-4 w-4 text-ink/40" />
          </Link>
        </section>

        <EvidenceImport have={have} githubUsername={p.github_username} onChanged={load} />
      </div>
    </>
  );
}

function LevelCard({ count, burst }: { count: number; burst: number }) {
  const lv = levelFor(count);
  return (
    <div className="relative flex items-center gap-3 rounded-2xl border border-sun-300 bg-sun-50 p-3 pr-5">
      {burst > 0 && <Confetti key={burst} />}
      <span key={lv.index} className="grid h-[52px] w-[52px] animate-pop place-items-center rounded-2xl bg-sun-400 font-display text-xl font-extrabold text-ink">
        {lv.index}
      </span>
      <span className="min-w-[9rem]">
        <span className="block text-xs font-semibold text-sun-700">Level {lv.index}</span>
        <span className="block font-display text-lg font-bold leading-tight">{lv.name}</span>
        {lv.next ? (
          <span className="mt-1 block">
            <span className="block h-1.5 overflow-hidden rounded-full bg-sun-200">
              <span className="block h-full rounded-full bg-sun-500 transition-all duration-700" style={{ width: `${lv.progress * 100}%` }} />
            </span>
            <span className="mt-0.5 block text-[11px] text-ink/55">{lv.toNext} more skill{lv.toNext === 1 ? "" : "s"} to {lv.next.name}</span>
          </span>
        ) : <span className="text-[11px] text-ink/55">Top level reached</span>}
      </span>
    </div>
  );
}

/** A short first-week checklist. It reads real progress, and folds away once everything is done. */
function Quest({ steps }: { steps: { done: boolean; title: string; hint: string; to: string | null }[] }) {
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
            return <li key={s.title}>{s.to && !s.done ? <Link to={s.to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>}</li>;
          })}
        </ol>
      )}
    </section>
  );
}

/** One category of skills: a compact card that shows a few skills and opens to show all of them. */
function Shelf({ group, items, total, fresh, onRemove }: {
  group: SkillGroup; items: [string, { label: string; sources: string[] }][]; total: number; fresh: string | null;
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
            <button aria-label={`Remove ${s.label}`} onClick={() => onRemove(uri, s.label)}
                    className="grid h-5 w-5 place-items-center rounded-full text-ink/25 transition hover:bg-hib-50 hover:text-hib-500 group-hover/chip:text-ink/50">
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
