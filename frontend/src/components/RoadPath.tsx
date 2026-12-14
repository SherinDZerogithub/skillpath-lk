import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, SKILL_GROUPS, SkillGroup, groupOf } from "../ui";

export type RoadSkill = { uri: string; label: string; known: boolean };
type Status = "not_started" | "in_progress" | "completed";
type Phase = { id: string; title: string; goal: string; color: string; group: SkillGroup; step: number; skills: RoadSkill[] };

/* One colour per stretch, in turn, so neighbours always differ. They carry white text, so each is dark enough to
   read on. Leaf green and yellow stay reserved for progress. */
const COLORS = ["#0e7c74", "#0369a1", "#b4500b", "#6b46b5", "#a82a3f"];
const TOPIC: Record<string, { name: string; goal: string }> = {
  db: { name: "Databases", goal: "Store data well and pull answers out of it." },
  code: { name: "Code", goal: "Write small programs that work, and fix them when they don't." },
  ai: { name: "Data and AI", goal: "Turn raw data into a finding you can explain." },
  platform: { name: "Platforms", goal: "Set up a real environment and run something on it." },
  eng: { name: "Engineering", goal: "Plan, test and improve a whole system, not only its code." },
  other: { name: "General skills", goal: "Build the working habits the role relies on." },
};
const INK = "#17233b";
const SHOWN = 5;

/** Turn prerequisite steps into phases. A small step is one phase. A big one is split by topic, which is safe
 *  because skills in the same step don't depend on each other. */
function toPhases(steps: RoadSkill[][]): Phase[] {
  const used = new Map<string, number>();
  let n = 0;
  return steps.flatMap((skills, step) => {
    const byGroup = new Map<string, RoadSkill[]>();
    const add = (id: string, s: RoadSkill[]) => byGroup.set(id, [...(byGroup.get(id) ?? []), ...s]);
    skills.forEach((s) => add(groupOf(s.label).id, [s]));
    const bySize = () => [...byGroup].sort((a, b) => b[1].length - a[1].length);
    if (skills.length <= SHOWN + 1) {
      const main = bySize()[0][0];
      byGroup.clear(); byGroup.set(main, skills);
    } else {
      for (const [id, s] of [...byGroup]) if (id !== "other" && s.length < 3) { byGroup.delete(id); add("other", s); }
    }
    return bySize().sort((a, b) => Number(a[0] === "other") - Number(b[0] === "other")).map(([id, s]) => {
      const { name, goal } = TOPIC[id], seen = used.get(id) ?? 0;
      used.set(id, seen + 1);
      return { id: `${step}-${id}`, title: seen ? `${name} ${seen + 1}` : name,
        goal: seen ? "Build on the earlier phases and go a level deeper." : goal, color: COLORS[n++ % COLORS.length], group: SKILL_GROUPS.find((g) => g.id === id)!, step, skills: s };
    });
  });
}

type Geometry = { width: number; height: number; cols: number; tops: number[] };

/** The winding road behind the phases: left to right, round the bend, right to left, and so on. */
function Road({ geo, colors }: { geo: Geometry; colors: string[] }) {
  const { width: W, height: H, cols, tops } = geo;
  const wide = cols > 1;
  const T = 44, lane = T / 2 + 2, R = wide ? 46 : 34, tip = wide ? 20 : 14;
  const rowY = (r: number) => tops[r * cols] + T / 2;
  const endRow = Math.floor((colors.length - 1) / cols);
  const endD = (((colors.length - 1) % cols) + 1) * (W / cols) - lane, endX = endRow % 2 ? W - endD : endD;
  const segs = colors.map((color, i) => {
    const r = Math.floor(i / cols), c = i % cols, last = i === colors.length - 1;
    const dir = r % 2 ? -1 : 1;
    const at = (d: number) => (dir === 1 ? d : W - d);        // distance travelled along this row -> x
    const y = rowY(r), cell = W / cols;
    const x0 = at(c ? c * cell : r ? lane + R : lane);
    if (c < cols - 1 || last) {
      const x1 = last ? endX : at((c + 1) * cell);
      return { color, d: `M${x0},${y} H${x1}`, dash: "", arrow: last ? null : { x: x1, y, dir } };
    }
    const turn = at(W - lane - R), side = at(W - lane), y2 = rowY(r + 1);
    const bend = `Q${side},${y} ${side},${y + R} V${y2 - R} Q${side},${y2} ${turn},${y2}`;
    return { color, d: `M${x0},${y} H${turn} ${bend}`, dash: `M${turn},${y} ${bend}`, arrow: { x: turn, y: y2, dir: -dir } };
  });
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width={W} height={H}>
      {segs.map((s, i) => <path key={i} d={s.d} fill="none" stroke={s.color} strokeWidth={T} />)}
      <circle cx={lane} cy={rowY(0)} r={T / 2} fill={colors[0]} />
      <circle cx={endX} cy={rowY(endRow)} r={T / 2} fill={INK} />
      {/* Arrows sit above the next stretch, so each phase visibly leads into the one after it. */}
      {segs.map((s, i) => s.arrow && (
        <path key={`a${i}`} fill={s.color} stroke="white" strokeWidth={2.5} strokeLinejoin="round" paintOrder="stroke"
              d={`M${s.arrow.x - s.arrow.dir},${s.arrow.y - T / 2 - 8} L${s.arrow.x + s.arrow.dir * tip},${s.arrow.y} L${s.arrow.x - s.arrow.dir},${s.arrow.y + T / 2 + 8} Z`} />
      ))}
      {segs.map((s, i) => s.arrow && (
        <path key={`b${i}`} fill="none" stroke={s.color} strokeWidth={T}
              d={`M${s.arrow.x - s.arrow.dir * 8},${s.arrow.y} h${s.arrow.dir * 8}`} />
      ))}
      {segs.map((s, i) => s.dash && <path key={`d${i}`} d={s.dash} fill="none" stroke="white" strokeOpacity={0.75} strokeWidth={2.5} strokeDasharray="11 10" />)}
    </svg>
  );
}

export default function RoadPath({ career, steps, status, ordered, focus, renderSkill }: {
  career: string; steps: RoadSkill[][]; status: Record<string, Status>; ordered: boolean; focus?: string | null;
  renderSkill: (s: RoadSkill) => ReactNode;
}) {
  const phases = useMemo(() => toPhases(steps), [steps]);
  const [open, setOpen] = useState<string | null>(focus ?? null);
  const listRef = useRef<HTMLOListElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);

  const measure = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const next: Geometry = { width: el.clientWidth, height: el.clientHeight, cols: el.clientWidth >= 820 ? 2 : 1,
      tops: [...el.querySelectorAll<HTMLElement>(":scope > li:not([data-road])")].map((li) => li.offsetTop) };
    setGeo((g) => (g && JSON.stringify(g) === JSON.stringify(next) ? g : next));
  }, []);
  useLayoutEffect(measure);
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (listRef.current) ro.observe(listRef.current);
    return () => ro.disconnect();
  }, [measure]);
  useEffect(() => {   // arriving from a career page with a skill picked: bring it into view
    if (focus) document.getElementById(`road-${focus}`)?.scrollIntoView({ block: "center" });
  }, []);

  const stateOf = (s: RoadSkill): Status => (s.known ? "completed" : status[s.uri] ?? "not_started");
  const doneIn = (p: Phase) => p.skills.filter((s) => stateOf(s) === "completed").length;
  const here = phases.findIndex((p) => doneIn(p) < p.skills.length);
  const firstStep = phases.filter((p) => p.step === 0).length;
  const cols = geo?.cols ?? 1;
  const colors = [...phases.map((p) => p.color), INK];

  /** Place cell i on the winding path and keep its text clear of the bends. */
  const place = (i: number) => {
    const r = Math.floor(i / cols), c = i % cols, flip = r % 2 === 1;
    const bendIn = c === 0 && r > 0, bendOut = c === cols - 1 && i < phases.length;
    const bendPad = cols > 1 ? 74 : 56;
    const before = bendIn ? bendPad + (cols > 1 ? 32 : 18) : c ? 34 : 12, after = bendOut ? bendPad - (cols > 1 ? 0 : 12) : 16;
    const side = bendOut ? 62 : cols > 1 ? 20 : 4, inner = c ? 20 : 4;
    return {
      cell: { gridRow: r + 1, gridColumn: flip ? cols - c : c + 1 },
      band: flip ? { paddingRight: before, paddingLeft: after } : { paddingLeft: before, paddingRight: after },
      body: flip ? { paddingRight: inner, paddingLeft: side } : { paddingLeft: inner, paddingRight: side },
      flip,
    };
  };
  const finish = place(phases.length);

  return (
    <section className="card mb-10 p-4 sm:p-7" aria-label={`Road to ${career}`}>
      <p className="mb-7 max-w-2xl text-sm text-ink/65">
        {!ordered || firstStep === phases.length ? "These phases don't depend on each other, so take them in any order."
          : firstStep > 1 ? `Phases 1 ${firstStep === 2 ? "and" : "to"} ${firstStep} can be done in any order. The ones after that build on them.`
          : "Each phase builds on the one before it."} Pick a skill to see resources and update your progress.
      </p>
      <ol ref={listRef} className="relative grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {phases.map((p, i) => {
          const at = place(i), done = doneIn(p), complete = done === p.skills.length;
          return (
            <li key={p.id} style={at.cell} className="relative z-10 min-w-0 pb-12">
              <div className={`flex h-11 items-center gap-2 ${at.flip && cols > 1 ? "flex-row-reverse justify-between" : "justify-between"}`} style={at.band}>
                <h3 className="flex min-w-0 items-center gap-2.5 font-display text-[15px] font-bold text-white sm:text-lg">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-sm" style={{ color: p.color }}>
                    <span className="sr-only">Phase </span>{i + 1}
                  </span>
                  <span className="truncate">{p.title}</span>
                </h3>
                {complete ? <span className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-leaf-700"><Icon name="check" className="h-3.5 w-3.5" /><span className="max-sm:sr-only">Done</span></span>
                  : i === here && <span className="flex shrink-0 items-center gap-1 rounded-full bg-sun-400 px-2.5 py-1 text-xs font-bold text-ink"><Icon name="pin" className="h-3.5 w-3.5" /><span><span className="max-sm:sr-only">You're </span><span className="max-sm:capitalize">here</span></span></span>}
              </div>
              <div style={at.body} className="pt-5">
                <PhaseBody phase={p} done={done} complete={complete} open={open} setOpen={setOpen} stateOf={stateOf} renderSkill={renderSkill} />
              </div>
            </li>
          );
        })}
        <li style={finish.cell} className="relative z-10 min-w-0 pb-2">
          <div className={`flex h-11 items-center ${finish.flip && cols > 1 ? "flex-row-reverse" : ""}`} style={finish.band}>
            <h3 className="flex min-w-0 items-center gap-2.5 font-display text-[15px] font-bold text-white sm:text-lg">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-sun-400 text-ink"><Icon name="flag" className="h-4 w-4" /></span>
              <span className="truncate">{career}</span>
            </h3>
          </div>
          <div style={finish.body} className="pt-5">
            <p className="font-semibold">{here === -1 ? "You've covered every skill on this road." : "Finish line"}</p>
            <p className="mt-1 max-w-md text-sm text-ink/65">{here === -1 ? "Next: build" : "When you get here, build"} a project that uses these skills, or look for an internship. Projects and experience matter to employers as much as skills.</p>
          </div>
        </li>
        {geo && geo.tops.length === colors.length && <li role="presentation" aria-hidden className="absolute inset-0 z-0" data-road><Road geo={geo} colors={colors} /></li>}
      </ol>
    </section>
  );
}

function PhaseBody({ phase, done, complete, open, setOpen, stateOf, renderSkill }: {
  phase: Phase; done: number; complete: boolean; open: string | null; setOpen: (uri: string | null) => void;
  stateOf: (s: RoadSkill) => Status; renderSkill: (s: RoadSkill) => ReactNode;
}) {
  const { color, goal } = phase;
  // What's left comes first, so a phase never opens on finished skills. A skill linked from another page leads.
  const [linked] = useState(open);
  const skills = useMemo(() => {
    const rank = (s: RoadSkill) => (s.uri === linked ? -1 : Number(s.known));
    return [...phase.skills].sort((a, b) => rank(a) - rank(b));
  }, [phase, linked]);
  const [all, setAll] = useState(false);
  const shown = skills.length <= SHOWN + 1 || all ? skills : skills.slice(0, SHOWN);
  const box = useRef<HTMLUListElement>(null);
  const [ends, setEnds] = useState<{ h: number; ys: number[] }>({ h: 0, ys: [] });
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const next = { h: el.offsetHeight, ys: [...el.querySelectorAll<HTMLElement>(":scope > li > button")].map((b) => b.offsetTop + b.offsetHeight / 2) };
    setEnds((e) => (JSON.stringify(e) === JSON.stringify(next) ? e : next));
  }, []);
  useLayoutEffect(measure);
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [measure]);

  // The icon sits beside the middle of the list, but never drifts far down when a skill is open.
  const hubY = Math.min(Math.max(ends.h / 2, 32), 112);
  return (
    <>
      <p className="mb-4 rounded-xl border border-dashed px-3 py-2 text-sm" style={{ borderColor: `${color}80`, background: `${color}0d` }}>
        <b style={{ color }}>Goal:</b> {goal} <span className="font-semibold whitespace-nowrap text-ink/60">{done} of {phase.skills.length} done</span>
      </p>
      <div className="relative flex gap-6 sm:gap-11">
        <span className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-white sm:h-16 sm:w-16"
              style={{ background: color, transform: `translateY(calc(${hubY}px - 50%))` }}>
          <Icon name={phase.group.icon} className="h-6 w-6 sm:h-8 sm:w-8" />
          {complete && <span className="absolute -top-1.5 -right-1.5 grid h-6 w-6 place-items-center rounded-full bg-leaf-500 ring-2 ring-white"><Icon name="check" className="h-3.5 w-3.5" /></span>}
        </span>
        <ul ref={box} className="relative min-w-0 flex-1 space-y-1">
          <li role="presentation" aria-hidden className="absolute top-0 right-full h-full w-6 sm:w-11">
            <svg className="h-full w-full overflow-visible" viewBox={`0 0 44 ${Math.max(ends.h, 1)}`} preserveAspectRatio="none">
              {ends.ys.slice(0, SHOWN + 1).map((y, i) => <path key={i} d={`M0,${hubY} C26,${hubY} 14,${y} 46,${y}`} fill="none" stroke={color} strokeOpacity={0.55} strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
            </svg>
          </li>
          {shown.map((s) => {
            const st = stateOf(s), on = open === s.uri;
            return (
              <li key={s.uri} id={`road-${s.uri}`}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : s.uri)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition pointer-coarse:py-2.5 ${on ? "bg-paper font-semibold" : "font-medium hover:bg-paper"}`}>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${st === "completed" ? "border-leaf-500 bg-leaf-500 text-white" : st === "in_progress" ? "border-sun-400 bg-sun-400 text-ink" : "border-ink/30 bg-white"}`}>
                    {st === "completed" && <Icon name="check" className="h-3 w-3" />}
                  </span>
                  <span className={`min-w-0 flex-1 first-letter:uppercase ${st === "completed" ? "text-leaf-700" : ""}`}>{s.label}</span>
                  {st === "in_progress" && <span className="hidden shrink-0 rounded-full bg-sun-100 sm:inline px-2 py-0.5 text-[11px] font-bold text-sun-700">Learning</span>}
                  <span className="sr-only">{st === "completed" ? ", done" : st === "not_started" ? ", not started" : ", learning"}</span>
                  <Icon name="chevron" className={`h-4 w-4 shrink-0 text-ink/35 transition ${on ? "rotate-90" : ""}`} />
                </button>
                {on && <div className="mt-1 mb-3 animate-page">{renderSkill(s)}</div>}
              </li>
            );
          })}
          {skills.length > SHOWN + 1 && (
            <li><button type="button" className="rounded-xl px-2 py-1.5 text-sm font-semibold hover:underline pointer-coarse:py-2.5" style={{ color }} onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `${skills.length - SHOWN} more skills`}
            </button></li>
          )}
        </ul>
      </div>
    </>
  );
}
