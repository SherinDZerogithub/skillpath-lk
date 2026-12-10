import { useEffect, useMemo, useRef, useState } from "react";
import { Confetti, Icon, SKILL_GROUPS, groupOf, useMediaQuery } from "../ui";
import SuggestResource from "./SuggestResource";

// The user-facing label for the internal "unlocked" status is "You have it".
export type MapStatus = "unlocked" | "learning" | "locked";
export type MapResource = { title: string; provider: string; url: string; is_local: boolean; cost_lkr: number | null };
export type MapNode = { uri: string; label: string; status: MapStatus; step: number | null; resources: MapResource[]; evidence?: boolean; evidenceSources?: string[] };

/* Geometry: one ring per status. Moving a skill forward moves it closer to the career in the middle. */
const W = 900, H = 680, CX = W / 2, CY = H / 2;
const RING: Record<MapStatus, number> = { unlocked: 108, learning: 182, locked: 250 };
const HUB_R = 58;
const STATUS_ORDER: MapStatus[] = ["unlocked", "learning", "locked"];
const STROKE: Record<MapStatus, string> = { unlocked: "#2e9e5b", learning: "#f5b82e", locked: "rgba(23,35,59,.18)" };
const HUB_FILL: Record<string, string> = { db: "#e0f2fe", code: "#cdebe6", ai: "#fdedc2", platform: "#cdeedb", eng: "#fad5dc", other: "#e7e9ee" };

type Placed = MapNode & { x: number; y: number; angle: number; group: string; lx: number; ly: number; right: boolean };

function SkillDetail({ selected, celebrate, busy, onSet, onClose, headingRef }: {
  selected: Placed; celebrate?: { uri: string; at: number } | null; busy?: boolean;
  onSet: (uri: string, label: string, s: "not_started" | "in_progress" | "completed") => void;
  onClose: () => void; headingRef?: React.RefObject<HTMLHeadingElement | null>;
}) {
  return <div key={selected.uri} className="card relative animate-page space-y-4 p-5">
    {celebrate?.uri === selected.uri && <Confetti key={celebrate.at} />}
    <div className="flex items-start justify-between gap-3"><div>
      <p className="text-xs font-semibold text-ink/50">{groupOf(selected.label).name}{selected.step != null && `, step ${selected.step + 1}`}</p>
      <h3 ref={headingRef} id="skill-map-selected-heading" tabIndex={-1} className="font-display text-xl font-bold leading-snug">{selected.label}</h3>
    </div><button aria-label="Close" className="rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button></div>
    {selected.status === "unlocked" ? <p className="flex items-center gap-2 rounded-2xl bg-leaf-50 p-3 text-sm font-semibold text-leaf-700"><Icon name="check" className="h-4 w-4" /> On your profile.</p> :
      <div className="grid grid-cols-3 gap-1 rounded-full bg-ink/5 p-1" role="group" aria-label={`Progress for ${selected.label}`}>
        {([ ["not_started", "Not yet"], ["in_progress", "Learning"], ["completed", "Done"] ] as const).map(([id, label]) => {
          const cur = selected.status === "learning" ? "in_progress" : "not_started"; const on = id === cur;
          return <button key={id} aria-pressed={on} disabled={busy} onClick={() => onSet(selected.uri, selected.label, id)} className={`rounded-full py-1.5 text-xs font-semibold transition pointer-coarse:py-2.5 pointer-coarse:text-sm ${on ? (id === "in_progress" ? "bg-sun-400 text-ink" : "bg-white text-ink shadow-sm") : "text-ink/50 hover:text-ink"}`}>{label}</button>;
        })}
      </div>}
    {selected.evidence && <p className="rounded-2xl bg-leaf-50 px-3 py-2 text-[11px] font-semibold text-leaf-700">Backed by evidence: {(selected.evidenceSources ?? []).map((s) => s === "github" ? "GitHub" : s === "linkedin" ? "LinkedIn" : "a certificate").join(", ")}</p>}
    {selected.resources.length ? <ul className="space-y-1">{selected.resources.map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer" className="group flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-brand-50"><Icon name="external" className="h-3.5 w-3.5 shrink-0 text-brand-600" /><span className="min-w-0 flex-1 truncate font-medium text-brand-700 group-hover:underline">{r.title}</span>{r.is_local && <span className="rounded-full bg-sun-100 px-2 py-0.5 text-[10px] font-bold text-sun-700">Sri Lanka</span>}</a></li>)}<li><SuggestResource skillUri={selected.uri} label={selected.label} buttonText="Suggest another" /></li></ul> : <div className="space-y-2"><p className="text-sm text-ink/50">No approved learning resources yet.</p><SuggestResource skillUri={selected.uri} label={selected.label} /></div>}
  </div>;
}

function layout(nodes: MapNode[]) {
  const groups = SKILL_GROUPS.map((g) => ({ g, items: nodes.filter((n) => groupOf(n.label).id === g.id) })).filter((x) => x.items.length);
  const GAP = 0.14;
  const weight = groups.reduce((a, x) => a + Math.max(x.items.length, 2), 0);
  const usable = Math.PI * 2 - GAP * groups.length;
  let a = -Math.PI / 2;
  const placed: Placed[] = [];
  const hubs: { id: string; name: string; icon: string; x: number; y: number; angle: number; count: number; unlocked: number }[] = [];
  for (const { g, items } of groups) {
    const span = (usable * Math.max(items.length, 2)) / weight;
    const mid = a + span / 2;
    hubs.push({ id: g.id, name: g.name, icon: g.icon, x: CX + Math.cos(mid) * HUB_R, y: CY + Math.sin(mid) * HUB_R, angle: mid,
      count: items.length, unlocked: items.filter((n) => n.status === "unlocked").length });
    // Spread each ring's skills across the whole branch, so a busy branch does not stack dots on one spoke.
    for (const st of STATUS_ORDER) {
      const ring = items.filter((n) => n.status === st).sort((p, q) => (p.step ?? -1) - (q.step ?? -1) || p.label.localeCompare(q.label));
      ring.forEach((n, i) => {
        const t = ring.length === 1 ? 0.5 : i / (ring.length - 1);
        const ang = a + span * (0.1 + 0.8 * t);
        const r = RING[st] + (st === "locked" && i % 2 ? 24 : 0);
        const x = CX + Math.cos(ang) * r, y = CY + Math.sin(ang) * r;
        const right = Math.cos(ang) >= 0;
        placed.push({ ...n, angle: ang, group: g.id, x, y, right, lx: x + Math.cos(ang) * 16 + (right ? 4 : -4), ly: y + Math.sin(ang) * 16 + 4 });
      });
    }
    a += span + GAP;
  }
  // Nudge outer labels apart vertically, side by side, so they never print on top of each other.
  for (const right of [true, false]) {
    const side = placed.filter((p) => p.status !== "unlocked" && p.right === right).sort((p, q) => p.ly - q.ly);
    for (let i = 1; i < side.length; i++) if (side[i].ly - side[i - 1].ly < 17) side[i].ly = side[i - 1].ly + 17;
    const over = side.length ? side[side.length - 1].ly - (H - 8) : 0;
    if (over > 0) for (let i = side.length - 1; i >= 0; i--) {
      side[i].ly -= over;
      if (i > 0 && side[i].ly - side[i - 1].ly >= 17) break;
      if (i > 0) side[i - 1].ly = Math.min(side[i - 1].ly, side[i].ly - 17);
    }
  }
  return { placed, hubs };
}

const short = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export default function SkillMap({ career, nodes, focus, onSet, busy, celebrate }: {
  career: string; nodes: MapNode[]; focus?: string | null; busy?: boolean;
  celebrate?: { uri: string; at: number } | null;
  onSet: (uri: string, label: string, s: "not_started" | "in_progress" | "completed") => void;
}) {
  const { placed, hubs } = useMemo(() => layout(nodes), [nodes]);
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<MapStatus>>(new Set());
  const isWide = useMediaQuery("(min-width: 1280px)");
  const scroller = useRef<HTMLDivElement>(null);
  const dotRefs = useRef(new Map<string, SVGGElement>());
  const returnFocus = useRef<SVGGElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasMobileOpen = useRef(false);
  useEffect(() => {   // on phones the map is wider than the screen: start with the career in view
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, []);
  const selected = placed.find((p) => p.uri === sel) ?? null;
  const mobileOpen = !isWide && !!selected;
  const closeSelected = () => { setSel(null); requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true })); };
  useEffect(() => { if (mobileOpen && !wasMobileOpen.current) headingRef.current?.focus({ preventScroll: true }); wasMobileOpen.current = mobileOpen; }, [mobileOpen]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); closeSelected(); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);
  useEffect(() => {
    if (!mobileOpen || !selected) return;
    const dot = dotRefs.current.get(selected.uri); if (!dot) return;
    const rect = dot.getBoundingClientRect(); const sheetTop = window.innerHeight * 0.4;
    if (rect.bottom > sheetTop) window.scrollBy({ top: rect.bottom - sheetTop + 16, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [sel, mobileOpen, selected]);
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, nodes.filter((n) => n.status === s).length])) as Record<MapStatus, number>;
  const hubOf = (id: string) => hubs.find((h) => h.id === id)!;
  const activeGroup = (hover && placed.find((p) => p.uri === hover)?.group) || selected?.group || null;

  function toggleHidden(s: MapStatus) {
    const next = new Set(hidden);
    next.has(s) ? next.delete(s) : next.add(s);
    setHidden(next);
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_300px]">
      <div className="card relative overflow-hidden p-3 sm:p-4" style={mobileOpen ? { paddingBottom: "60vh" } : undefined}>
        {/* Legend doubles as a filter */}
        <div className="mb-1 flex flex-wrap items-center gap-2 px-2 pt-1">
          {STATUS_ORDER.map((s) => (
            <button key={s} aria-pressed={!hidden.has(s)} onClick={() => toggleHidden(s)}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition
                                ${hidden.has(s) ? "border-ink/10 text-ink/35 line-through" : "border-ink/15 text-ink/75 hover:border-ink/30"}`}>
              <span className={`h-3 w-3 rounded-full ${s === "unlocked" ? "bg-leaf-500" : s === "learning" ? "bg-sun-400" : "border-2 border-dashed border-ink/30"}`} />
              {s === "unlocked" ? "You have it" : s === "learning" ? "Learning" : "Not yet"} {counts[s]}
            </button>
          ))}
          <span className="ml-auto hidden text-xs text-ink/45 sm:block">The closer to the middle, the closer you are to the career.</span>
        </div>

        <div ref={scroller} className="-mx-3 overflow-x-auto px-3 sm:mx-0 sm:px-0">
        <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-auto w-full min-w-[620px] max-w-[980px] select-none" role="img"
             aria-label={`Skill map for ${career}: ${counts.unlocked} on your profile, ${counts.learning} learning, ${counts.locked} not yet on your profile`}
             onClick={() => closeSelected()}>
          {/* status rings */}
          {STATUS_ORDER.map((s) => (
            <g key={s}>
              <circle cx={CX} cy={CY} r={RING[s] + 13} fill="none" stroke={s === "unlocked" ? "#cdeedb" : s === "learning" ? "#fdedc2" : "rgba(23,35,59,.07)"}
                      strokeWidth={s === "locked" ? 1.5 : 34} strokeDasharray={s === "locked" ? "3 7" : undefined} opacity={s === "locked" ? 1 : 0.45} />
            </g>
          ))}

          {/* spokes: career -> category hub -> skill */}
          {placed.filter((p) => !hidden.has(p.status)).map((p) => {
            const h = hubOf(p.group);
            const dim = activeGroup && activeGroup !== p.group;
            return (
              <path key={`e-${p.uri}`} d={`M${h.x},${h.y} Q${CX + Math.cos(p.angle) * (HUB_R + 40)},${CY + Math.sin(p.angle) * (HUB_R + 40)} ${p.x},${p.y}`}
                    fill="none" stroke={STROKE[p.status]} strokeWidth={p.status === "locked" ? 1.2 : 2}
                    strokeDasharray={p.status === "locked" ? "4 5" : undefined}
                    style={{ transition: "d 700ms cubic-bezier(.2,.8,.2,1), opacity 200ms" }} opacity={dim ? 0.25 : 1} />
            );
          })}
          {hubs.map((h) => <line key={`hl-${h.id}`} x1={CX} y1={CY} x2={h.x} y2={h.y} stroke="rgba(23,35,59,.15)" strokeWidth={2} />)}

          {/* category hubs */}
          {hubs.map((h) => (
            <g key={h.id} transform={`translate(${h.x},${h.y})`} opacity={activeGroup && activeGroup !== h.id ? 0.45 : 1}>
              <title>{`${h.name}: ${h.unlocked} of ${h.count} on your profile`}</title>
              <circle r={17} fill={HUB_FILL[h.id] ?? "#eee"} stroke="white" strokeWidth={3} />
              <text textAnchor="middle" dy="4" fontSize="11" fontWeight="700" fill="#17233b">{h.unlocked}/{h.count}</text>
            </g>
          ))}

          {/* the career */}
          <g transform={`translate(${CX},${CY})`}>
            <circle r={44} fill="#17233b" />
            <circle r={44} fill="none" stroke="#f5b82e" strokeWidth={4}
                    strokeDasharray={`${2 * Math.PI * 44 * (counts.unlocked / Math.max(nodes.length, 1))} 999`} transform="rotate(-90)"
                    style={{ transition: "stroke-dasharray 700ms" }} />
            {career.split(" ").slice(0, 2).map((w, i, arr) => (
              <text key={i} textAnchor="middle" dy={(i - (arr.length - 1) / 2) * 15 + 5} fontSize="13" fontWeight="800" fill="white"
                    fontFamily="Bricolage Grotesque, Figtree, sans-serif">{w}</text>
            ))}
          </g>

          {/* skills */}
          {placed.map((p) => {
            const isSel = p.uri === sel, isHover = p.uri === hover;
            const dim = activeGroup && activeGroup !== p.group && !isSel;
            const showLabel = p.status !== "unlocked" || isSel || isHover;
            return (
              <g key={p.uri} ref={(el) => { if (el) dotRefs.current.set(p.uri, el); else dotRefs.current.delete(p.uri); }} role="button" tabIndex={hidden.has(p.status) ? -1 : 0} aria-label={`${p.label}, ${p.status === "unlocked" ? "You have it" : p.status === "learning" ? "Learning" : "Not yet"}`}
                 style={{ transform: `translate(${p.x}px, ${p.y}px)`, transition: "transform 700ms cubic-bezier(.2,.8,.2,1), opacity 200ms", cursor: "pointer",
                          opacity: hidden.has(p.status) ? 0 : dim ? 0.3 : 1, pointerEvents: hidden.has(p.status) ? "none" : undefined }}
                 onClick={(e) => { e.stopPropagation(); returnFocus.current = e.currentTarget; setSel(p.uri); }}
                 onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); returnFocus.current = e.currentTarget; setSel(p.uri); } }}
                 onMouseEnter={() => setHover(p.uri)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.uri)} onBlur={() => setHover(null)}>
                <circle r={24} fill="transparent" />
                {isSel && <circle r={19} fill="none" stroke="#0e7c74" strokeWidth={3} />}
                <circle r={isSel || isHover ? 12 : 10}
                        fill={p.status === "unlocked" ? "#2e9e5b" : p.status === "learning" ? "#f5b82e" : "white"}
                        stroke={p.status === "locked" ? "rgba(23,35,59,.35)" : "white"} strokeWidth={2}
                        strokeDasharray={p.status === "locked" ? "3 3" : undefined} style={{ transition: "r 150ms" }} />
                {p.status === "unlocked" && <path d="M-4.5 0.5l3 3 6-6.5" fill="none" stroke="white" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
                {p.evidence && <g transform="translate(9,-11)"><title>{`Backed by evidence: ${(p.evidenceSources ?? []).map((s) => s === "github" ? "GitHub" : s === "linkedin" ? "LinkedIn" : "a certificate").join(", ")}`}</title><circle r="6" fill="#e7f7ed" stroke="white" strokeWidth="1.5" /><path d="M-2 0l1.4 1.5L2.5-2" fill="none" stroke="#24824a" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></g>}
                {showLabel && p.status === "learning" && !isSel && !isHover && (() => {
                  const w = short(p.label).length * 6.9 + 14;
                  return <rect x={p.right ? p.lx - p.x - 7 : p.lx - p.x - w + 7} y={p.ly - p.y - 13} width={w} height={19} rx={9.5} fill="#fdedc2" />;
                })()}
                {showLabel && <text x={p.lx - p.x} y={p.ly - p.y} textAnchor={p.right ? "start" : "end"} fontSize={isSel || isHover ? 15 : 13}
                      fontWeight={isSel || isHover ? 700 : 500} fill={p.status === "locked" && !isSel && !isHover ? "rgba(23,35,59,.55)" : "#17233b"}
                      paintOrder="stroke" stroke="#ffffff" strokeWidth={4} strokeLinejoin="round">
                  {isSel || isHover ? p.label : short(p.label)}
                </text>}
              </g>
            );
          })}
        </svg>
        </div>
        <p className="px-2 pb-1 text-xs text-ink/45 sm:hidden">Swipe sideways to see the whole map. The closer to the middle, the closer you are to the career. Tap a dot.</p>
      </div>

      {/* Detail panel */}
      <aside className="xl:sticky xl:top-24 xl:self-start">
        {selected ? (isWide ? <SkillDetail selected={selected} celebrate={celebrate} busy={busy} onSet={onSet} onClose={closeSelected} /> : null) : (`n        )}seEffect, useMemo, useRef, useState } from "react";
import { Confetti, Icon, SKILL_GROUPS, groupOf, useMediaQuery } from "../ui";
import SuggestResource from "./SuggestResource";

// The user-facing label for the internal "unlocked" status is "You have it".
export type MapStatus = "unlocked" | "learning" | "locked";
export type MapResource = { title: string; provider: string; url: string; is_local: boolean; cost_lkr: number | null };
export type MapNode = { uri: string; label: string; status: MapStatus; step: number | null; resources: MapResource[]; evidence?: boolean; evidenceSources?: string[] };

/* Geometry: one ring per status. Moving a skill forward moves it closer to the career in the middle. */
const W = 900, H = 680, CX = W / 2, CY = H / 2;
const RING: Record<MapStatus, number> = { unlocked: 108, learning: 182, locked: 250 };
const HUB_R = 58;
const STATUS_ORDER: MapStatus[] = ["unlocked", "learning", "locked"];
const STROKE: Record<MapStatus, string> = { unlocked: "#2e9e5b", learning: "#f5b82e", locked: "rgba(23,35,59,.18)" };
const HUB_FILL: Record<string, string> = { db: "#e0f2fe", code: "#cdebe6", ai: "#fdedc2", platform: "#cdeedb", eng: "#fad5dc", other: "#e7e9ee" };

type Placed = MapNode & { x: number; y: number; angle: number; group: string; lx: number; ly: number; right: boolean };

function SkillDetail({ selected, celebrate, busy, onSet, onClose, headingRef }: {
  selected: Placed; celebrate?: { uri: string; at: number } | null; busy?: boolean;
  onSet: (uri: string, label: string, s: "not_started" | "in_progress" | "completed") => void;
  onClose: () => void; headingRef?: React.RefObject<HTMLHeadingElement | null>;
}) {
  return <div key={selected.uri} className="card relative animate-page space-y-4 p-5">
    {celebrate?.uri === selected.uri && <Confetti key={celebrate.at} />}
    <div className="flex items-start justify-between gap-3"><div>
      <p className="text-xs font-semibold text-ink/50">{groupOf(selected.label).name}{selected.step != null ? `, step ${selected.step + 1}` : ""}</p>
      <h3 ref={headingRef} id="skill-map-selected-heading" tabIndex={-1} className="font-display text-xl font-bold leading-snug">{selected.label}</h3>
    </div><button aria-label="Close" className="rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button></div>
    {selected.status === "unlocked" ? <p className="flex items-center gap-2 rounded-2xl bg-leaf-50 p-3 text-sm font-semibold text-leaf-700"><Icon name="check" className="h-4 w-4" /> On your profile.</p> :
      <div className="grid grid-cols-3 gap-1 rounded-full bg-ink/5 p-1" role="group" aria-label={`Progress for ${selected.label}`}>
        {([ ["not_started", "Not yet"], ["in_progress", "Learning"], ["completed", "Done"] ] as const).map(([id, label]) => {
          const cur = selected.status === "learning" ? "in_progress" : "not_started"; const on = id === cur;
          return <button key={id} aria-pressed={on} disabled={busy} onClick={() => onSet(selected.uri, selected.label, id)} className={`rounded-full py-1.5 text-xs font-semibold transition pointer-coarse:py-2.5 pointer-coarse:text-sm ${on ? (id === "in_progress" ? "bg-sun-400 text-ink" : "bg-white text-ink shadow-sm") : "text-ink/50 hover:text-ink"}`}>{label}</button>;
        })}
      </div>}
    {selected.evidence && <p className="rounded-2xl bg-leaf-50 px-3 py-2 text-[11px] font-semibold text-leaf-700">Backed by evidence: {(selected.evidenceSources ?? []).map((s) => s === "github" ? "GitHub" : s === "linkedin" ? "LinkedIn" : "a certificate").join(", ")}</p>}
    {selected.resources.length ? <ul className="space-y-1">{selected.resources.map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer" className="group flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-brand-50"><Icon name="external" className="h-3.5 w-3.5 shrink-0 text-brand-600" /><span className="min-w-0 flex-1 truncate font-medium text-brand-700 group-hover:underline">{r.title}</span>{r.is_local && <span className="rounded-full bg-sun-100 px-2 py-0.5 text-[10px] font-bold text-sun-700">Sri Lanka</span>}</a></li>)}<li><SuggestResource skillUri={selected.uri} label={selected.label} buttonText="Suggest another" /></li></ul> : <div className="space-y-2"><p className="text-sm text-ink/50">No approved learning resources yet.</p><SuggestResource skillUri={selected.uri} label={selected.label} /></div>}
  </div>;
}

function layout(nodes: MapNode[]) {
  const groups = SKILL_GROUPS.map((g) => ({ g, items: nodes.filter((n) => groupOf(n.label).id === g.id) })).filter((x) => x.items.length);
  const GAP = 0.14;
  const weight = groups.reduce((a, x) => a + Math.max(x.items.length, 2), 0);
  const usable = Math.PI * 2 - GAP * groups.length;
  let a = -Math.PI / 2;
  const placed: Placed[] = [];
  const hubs: { id: string; name: string; icon: string; x: number; y: number; angle: number; count: number; unlocked: number }[] = [];
  for (const { g, items } of groups) {
    const span = (usable * Math.max(items.length, 2)) / weight;
    const mid = a + span / 2;
    hubs.push({ id: g.id, name: g.name, icon: g.icon, x: CX + Math.cos(mid) * HUB_R, y: CY + Math.sin(mid) * HUB_R, angle: mid,
      count: items.length, unlocked: items.filter((n) => n.status === "unlocked").length });
    // Spread each ring's skills across the whole branch, so a busy branch does not stack dots on one spoke.
    for (const st of STATUS_ORDER) {
      const ring = items.filter((n) => n.status === st).sort((p, q) => (p.step ?? -1) - (q.step ?? -1) || p.label.localeCompare(q.label));
      ring.forEach((n, i) => {
        const t = ring.length === 1 ? 0.5 : i / (ring.length - 1);
        const ang = a + span * (0.1 + 0.8 * t);
        const r = RING[st] + (st === "locked" && i % 2 ? 24 : 0);
        const x = CX + Math.cos(ang) * r, y = CY + Math.sin(ang) * r;
        const right = Math.cos(ang) >= 0;
        placed.push({ ...n, angle: ang, group: g.id, x, y, right, lx: x + Math.cos(ang) * 16 + (right ? 4 : -4), ly: y + Math.sin(ang) * 16 + 4 });
      });
    }
    a += span + GAP;
  }
  // Nudge outer labels apart vertically, side by side, so they never print on top of each other.
  for (const right of [true, false]) {
    const side = placed.filter((p) => p.status !== "unlocked" && p.right === right).sort((p, q) => p.ly - q.ly);
    for (let i = 1; i < side.length; i++) if (side[i].ly - side[i - 1].ly < 17) side[i].ly = side[i - 1].ly + 17;
    const over = side.length ? side[side.length - 1].ly - (H - 8) : 0;
    if (over > 0) for (let i = side.length - 1; i >= 0; i--) {
      side[i].ly -= over;
      if (i > 0 && side[i].ly - side[i - 1].ly >= 17) break;
      if (i > 0) side[i - 1].ly = Math.min(side[i - 1].ly, side[i].ly - 17);
    }
  }
  return { placed, hubs };
}

const short = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export default function SkillMap({ career, nodes, focus, onSet, busy, celebrate }: {
  career: string; nodes: MapNode[]; focus?: string | null; busy?: boolean;
  celebrate?: { uri: string; at: number } | null;
  onSet: (uri: string, label: string, s: "not_started" | "in_progress" | "completed") => void;
}) {
  const { placed, hubs } = useMemo(() => layout(nodes), [nodes]);
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<MapStatus>>(new Set());
  const isWide = useMediaQuery("(min-width: 1280px)");
  const scroller = useRef<HTMLDivElement>(null);
  const dotRefs = useRef(new Map<string, SVGGElement>());
  const returnFocus = useRef<SVGGElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasMobileOpen = useRef(false);
  useEffect(() => {   // on phones the map is wider than the screen: start with the career in view
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, []);
  const selected = placed.find((p) => p.uri === sel) ?? null;
  const mobileOpen = !isWide && !!selected;
  const closeSelected = () => { setSel(null); requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true })); };
  useEffect(() => { if (mobileOpen && !wasMobileOpen.current) headingRef.current?.focus({ preventScroll: true }); wasMobileOpen.current = mobileOpen; }, [mobileOpen]);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); closeSelected(); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);
  useEffect(() => {
    if (!mobileOpen || !selected) return;
    const dot = dotRefs.current.get(selected.uri); if (!dot) return;
    const rect = dot.getBoundingClientRect(); const sheetTop = window.innerHeight * 0.4;
    if (rect.bottom > sheetTop) window.scrollBy({ top: rect.bottom - sheetTop + 16, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [sel, mobileOpen, selected]);
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, nodes.filter((n) => n.status === s).length])) as Record<MapStatus, number>;
  const hubOf = (id: string) => hubs.find((h) => h.id === id)!;
  const activeGroup = (hover && placed.find((p) => p.uri === hover)?.group) || selected?.group || null;

  function toggleHidden(s: MapStatus) {
    const next = new Set(hidden);
    next.has(s) ? next.delete(s) : next.add(s);
    setHidden(next);
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_300px]">
      <div className="card relative overflow-hidden p-3 sm:p-4" style={mobileOpen ? { paddingBottom: "60vh" } : undefined}>
        {/* Legend doubles as a filter */}
        <div className="mb-1 flex flex-wrap items-center gap-2 px-2 pt-1">
          {STATUS_ORDER.map((s) => (
            <button key={s} aria-pressed={!hidden.has(s)} onClick={() => toggleHidden(s)}
                    className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition
                                ${hidden.has(s) ? "border-ink/10 text-ink/35 line-through" : "border-ink/15 text-ink/75 hover:border-ink/30"}`}>
              <span className={`h-3 w-3 rounded-full ${s === "unlocked" ? "bg-leaf-500" : s === "learning" ? "bg-sun-400" : "border-2 border-dashed border-ink/30"}`} />
              {s === "unlocked" ? "You have it" : s === "learning" ? "Learning" : "Not yet"} {counts[s]}
            </button>
          ))}
          <span className="ml-auto hidden text-xs text-ink/45 sm:block">The closer to the middle, the closer you are to the career.</span>
        </div>

        <div ref={scroller} className="-mx-3 overflow-x-auto px-3 sm:mx-0 sm:px-0">
        <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto h-auto w-full min-w-[620px] max-w-[980px] select-none" role="img"
             aria-label={`Skill map for ${career}: ${counts.unlocked} on your profile, ${counts.learning} learning, ${counts.locked} not yet on your profile`}
             onClick={() => setSel(null)}>
          {/* status rings */}
          {STATUS_ORDER.map((s) => (
            <g key={s}>
              <circle cx={CX} cy={CY} r={RING[s] + 13} fill="none" stroke={s === "unlocked" ? "#cdeedb" : s === "learning" ? "#fdedc2" : "rgba(23,35,59,.07)"}
                      strokeWidth={s === "locked" ? 1.5 : 34} strokeDasharray={s === "locked" ? "3 7" : undefined} opacity={s === "locked" ? 1 : 0.45} />
            </g>
          ))}

          {/* spokes: career -> category hub -> skill */}
          {placed.filter((p) => !hidden.has(p.status)).map((p) => {
            const h = hubOf(p.group);
            const dim = activeGroup && activeGroup !== p.group;
            return (
              <path key={`e-${p.uri}`} d={`M${h.x},${h.y} Q${CX + Math.cos(p.angle) * (HUB_R + 40)},${CY + Math.sin(p.angle) * (HUB_R + 40)} ${p.x},${p.y}`}
                    fill="none" stroke={STROKE[p.status]} strokeWidth={p.status === "locked" ? 1.2 : 2}
                    strokeDasharray={p.status === "locked" ? "4 5" : undefined}
                    style={{ transition: "d 700ms cubic-bezier(.2,.8,.2,1), opacity 200ms" }} opacity={dim ? 0.25 : 1} />
            );
          })}
          {hubs.map((h) => <line key={`hl-${h.id}`} x1={CX} y1={CY} x2={h.x} y2={h.y} stroke="rgba(23,35,59,.15)" strokeWidth={2} />)}

          {/* category hubs */}
          {hubs.map((h) => (
            <g key={h.id} transform={`translate(${h.x},${h.y})`} opacity={activeGroup && activeGroup !== h.id ? 0.45 : 1}>
              <title>{`${h.name}: ${h.unlocked} of ${h.count} on your profile`}</title>
              <circle r={17} fill={HUB_FILL[h.id] ?? "#eee"} stroke="white" strokeWidth={3} />
              <text textAnchor="middle" dy="4" fontSize="11" fontWeight="700" fill="#17233b">{h.unlocked}/{h.count}</text>
            </g>
          ))}

          {/* the career */}
          <g transform={`translate(${CX},${CY})`}>
            <circle r={44} fill="#17233b" />
            <circle r={44} fill="none" stroke="#f5b82e" strokeWidth={4}
                    strokeDasharray={`${2 * Math.PI * 44 * (counts.unlocked / Math.max(nodes.length, 1))} 999`} transform="rotate(-90)"
                    style={{ transition: "stroke-dasharray 700ms" }} />
            {career.split(" ").slice(0, 2).map((w, i, arr) => (
              <text key={i} textAnchor="middle" dy={(i - (arr.length - 1) / 2) * 15 + 5} fontSize="13" fontWeight="800" fill="white"
                    fontFamily="Bricolage Grotesque, Figtree, sans-serif">{w}</text>
            ))}
          </g>

          {/* skills */}
          {placed.map((p) => {
            const isSel = p.uri === sel, isHover = p.uri === hover;
            const dim = activeGroup && activeGroup !== p.group && !isSel;
            const showLabel = p.status !== "unlocked" || isSel || isHover;
            return (
              <g key={p.uri} ref={(el) => { if (el) dotRefs.current.set(p.uri, el); else dotRefs.current.delete(p.uri); }} role="button" tabIndex={hidden.has(p.status) ? -1 : 0} aria-label={`${p.label}, ${p.status === "unlocked" ? "You have it" : p.status === "learning" ? "Learning" : "Not yet"}`}
                 style={{ transform: `translate(${p.x}px, ${p.y}px)`, transition: "transform 700ms cubic-bezier(.2,.8,.2,1), opacity 200ms", cursor: "pointer",
                          opacity: hidden.has(p.status) ? 0 : dim ? 0.3 : 1, pointerEvents: hidden.has(p.status) ? "none" : undefined }}
                 onClick={(e) => { e.stopPropagation(); returnFocus.current = e.currentTarget; setSel(p.uri); }}
                 onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); returnFocus.current = e.currentTarget; setSel(p.uri); } }}
                 onMouseEnter={() => setHover(p.uri)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(p.uri)} onBlur={() => setHover(null)}>
                <circle r={24} fill="transparent" />
                {isSel && <circle r={19} fill="none" stroke="#0e7c74" strokeWidth={3} />}
                <circle r={isSel || isHover ? 12 : 10}
                        fill={p.status === "unlocked" ? "#2e9e5b" : p.status === "learning" ? "#f5b82e" : "white"}
                        stroke={p.status === "locked" ? "rgba(23,35,59,.35)" : "white"} strokeWidth={2}
                        strokeDasharray={p.status === "locked" ? "3 3" : undefined} style={{ transition: "r 150ms" }} />
                {p.status === "unlocked" && <path d="M-4.5 0.5l3 3 6-6.5" fill="none" stroke="white" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
                {p.evidence && <g transform="translate(9,-11)"><title>{`Backed by evidence: ${(p.evidenceSources ?? []).map((s) => s === "github" ? "GitHub" : s === "linkedin" ? "LinkedIn" : "a certificate").join(", ")}`}</title><circle r="6" fill="#e7f7ed" stroke="white" strokeWidth="1.5" /><path d="M-2 0l1.4 1.5L2.5-2" fill="none" stroke="#24824a" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></g>}
                {showLabel && p.status === "learning" && !isSel && !isHover && (() => {
                  const w = short(p.label).length * 6.9 + 14;
                  return <rect x={p.right ? p.lx - p.x - 7 : p.lx - p.x - w + 7} y={p.ly - p.y - 13} width={w} height={19} rx={9.5} fill="#fdedc2" />;
                })()}
                {showLabel && <text x={p.lx - p.x} y={p.ly - p.y} textAnchor={p.right ? "start" : "end"} fontSize={isSel || isHover ? 15 : 13}
                      fontWeight={isSel || isHover ? 700 : 500} fill={p.status === "locked" && !isSel && !isHover ? "rgba(23,35,59,.55)" : "#17233b"}
                      paintOrder="stroke" stroke="#ffffff" strokeWidth={4} strokeLinejoin="round">
                  {isSel || isHover ? p.label : short(p.label)}
                </text>}
              </g>
            );
          })}
        </svg>
        </div>
        <p className="px-2 pb-1 text-xs text-ink/45 sm:hidden">Swipe sideways to see the whole map. The closer to the middle, the closer you are to the career. Tap a dot.</p>
      </div>

      {/* Detail panel */}
      <aside className="xl:sticky xl:top-24 xl:self-start">
        {selected ? (isWide ? (
          <div key={selected.uri} className="card relative animate-page space-y-4 p-5">
            {celebrate?.uri === selected.uri && <Confetti key={celebrate.at} />}
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-ink/50">{groupOf(selected.label).name}{selected.step != null ? `, step ${selected.step + 1}` : ""}</p>
                <h3 className="font-display text-xl font-bold leading-snug">{selected.label}</h3>
              </div>
              <button aria-label="Close" className="rounded-full p-1.5 hover:bg-paper" onClick={() => setSel(null)}><Icon name="x" className="h-4 w-4" /></button>
            </div>

            {selected.status === "unlocked" ? (
              <p className="flex items-center gap-2 rounded-2xl bg-leaf-50 p-3 text-sm font-semibold text-leaf-700">
                <Icon name="check" className="h-4 w-4" /> On your profile.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-1 rounded-full bg-ink/5 p-1" role="group" aria-label={`Progress for ${selected.label}`}>
                {([["not_started", "Not yet"], ["in_progress", "Learning"], ["completed", "Done"]] as const).map(([id, label]) => {
                  const cur = selected.status === "learning" ? "in_progress" : "not_started";
                  const on = id === cur;
                  return (
                    <button key={id} aria-pressed={on} disabled={busy}
                            onClick={() => onSet(selected.uri, selected.label, id)}
                            className={`rounded-full py-1.5 text-xs font-semibold transition pointer-coarse:py-2.5 pointer-coarse:text-sm ${on ? (id === "in_progress" ? "bg-sun-400 text-ink" : "bg-white text-ink shadow-sm") : "text-ink/50 hover:text-ink"}`}>
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
            {selected.evidence && <p className="rounded-2xl bg-leaf-50 px-3 py-2 text-[11px] font-semibold text-leaf-700">Backed by evidence: {(selected.evidenceSources ?? []).map((s) => s === "github" ? "GitHub" : s === "linkedin" ? "LinkedIn" : "a certificate").join(", ")}</p>}

            {selected.resources.length > 0 ? (
              <ul className="space-y-1">
                {selected.resources.map((r) => (
                  <li key={r.url}>
                    <a href={r.url} target="_blank" rel="noreferrer" className="group flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-brand-50">
                      <Icon name="external" className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                      <span className="min-w-0 flex-1 truncate font-medium text-brand-700 group-hover:underline">{r.title}</span>
                      {r.is_local && <span className="rounded-full bg-sun-100 px-2 py-0.5 text-[10px] font-bold text-sun-700">Sri Lanka</span>}
                    </a>
                  </li>
                ))}
                <li><SuggestResource skillUri={selected.uri} label={selected.label} buttonText="Suggest another" /></li>
              </ul>
            ) : (
              <div className="space-y-2"><p className="text-sm text-ink/50">No approved learning resources yet.</p><SuggestResource skillUri={selected.uri} label={selected.label} /></div>
            )}
          </div>
        ) : null) : (
          <div className="card space-y-3 p-5">
            <h3 className="font-display text-lg font-bold">How to read the map</h3>
            <ul className="space-y-2.5 text-sm text-ink/70">
              <li className="flex gap-2.5"><span className="mt-1 h-3 w-3 shrink-0 rounded-full bg-leaf-500" />Green dots in the inner ring are skills you already have.</li>
              <li className="flex gap-2.5"><span className="mt-1 h-3 w-3 shrink-0 rounded-full bg-sun-400" />Yellow dots are skills you're learning right now.</li>
              <li className="flex gap-2.5"><span className="mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-dashed border-ink/30" />Dashed dots on the outside are not yet on your profile.</li>
              <li className="flex gap-2.5"><span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-brand-100 text-[8px] font-bold">3/7</span>Small circles group skills by type and count how many are on your profile.</li>
            </ul>
            <p className="rounded-2xl bg-paper p-3 text-sm font-medium">Click any dot to see resources and move it a ring closer.</p>
            {counts.unlocked > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-leaf-700">In your inner ring</p>
                <div className="flex flex-wrap gap-1.5">
                  {placed.filter((n) => n.status === "unlocked").map((n) => (
                    <button key={n.uri} onMouseEnter={() => setHover(n.uri)} onMouseLeave={() => setHover(null)} onClick={() => setSel(n.uri)}
                            className="rounded-full bg-leaf-50 px-2.5 py-1 text-xs font-medium text-leaf-700 hover:bg-leaf-100">{n.label}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </aside>
      {mobileOpen && selected && <section role="dialog" aria-modal="false" aria-labelledby="skill-map-selected-heading" className="fixed inset-x-0 bottom-0 z-40 max-h-[60vh] overflow-y-auto rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl xl:hidden">
        <div className="sticky top-0 z-10 flex justify-center bg-white pt-2"><span className="h-1 w-10 rounded-full bg-ink/20" /></div>
        <SkillDetail selected={selected} celebrate={celebrate} busy={busy} onSet={onSet} onClose={closeSelected} headingRef={headingRef} />
      </section>}
    </div>
  );
}
