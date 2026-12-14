import { useEffect, useRef, useState } from "react";
import { CAREER_INFO, Icon, Ring } from "../ui";

export type CareerRow = { occupation_uri: string; display_name: string; essential_coverage: number; missing_essential: number };
export type Answers = Record<string, "yes" | "no">;

/* Neighbours on the map are related jobs. Careers missing from this list go at the end. */
const ORDER = ["Software Engineer", "Web Developer", "Mobile Developer", "QA Engineer", "DevOps Engineer", "Cloud Engineer",
  "Cybersecurity Engineer", "Data Analyst", "Data Scientist", "AI Engineer"];
const place = (name: string) => { const i = ORDER.indexOf(name); return i < 0 ? ORDER.length : i; };
const pct = (n: number) => Math.round(n * 100);

const YOU = 60;
/** Distance from "You" as a share of the map: 0% of the skills sits on the edge, 100% right beside you. */
const reach = (coverage: number) => 0.45 + 0.55 * (1 - Math.max(0, Math.min(1, coverage)));

/** Every career around the student. Distance is the real skill gap; the dotted path runs to the one that is open. */
export function CareerMap({ rows, selected, goal, answers, closest, onSelect }: {
  rows: CareerRow[]; selected: string | null; goal: string | null; answers: Answers; closest: Set<string>; onSelect: (uri: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!box.current) return;
    const watcher = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  const cx = size.w / 2, cy = size.h / 2;
  const narrow = size.w < 480, node = narrow ? 42 : 50;
  const rx = Math.max(0, cx - (narrow ? 42 : 68)), ry = Math.max(0, cy - (narrow ? 70 : 66));
  const sorted = [...rows].sort((a, b) => place(a.display_name) - place(b.display_name) || a.display_name.localeCompare(b.display_name));
  const nodes = sorted.map((row, i) => {
    const angle = -Math.PI / 2 + (i / sorted.length) * Math.PI * 2;
    const r = reach(row.essential_coverage);
    return { row, x: cx + Math.cos(angle) * rx * r, y: cy + Math.sin(angle) * ry * r, above: Math.sin(angle) < 0.01 };
  });
  const open = nodes.find((n) => n.row.occupation_uri === selected);

  return (
    <div ref={box} className="relative h-135 w-full sm:h-115">
      {size.w > 0 && <>
        <svg className="absolute inset-0 h-full w-full" aria-hidden>
          {[0, 0.5, 1].map((c) => <ellipse key={c} cx={cx} cy={cy} rx={rx * reach(c)} ry={ry * reach(c)} fill="none" stroke="white" strokeOpacity={0.16} />)}
          {open && <g key={open.row.occupation_uri}>
            {trail(cx, cy, open.x, open.y, node).map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={3.2} fill="white" className="career-dot" style={{ animationDelay: `${i * 28}ms` }} />
            ))}
          </g>}
        </svg>
        <span className="absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ink font-display font-bold text-white"
              style={{ left: cx, top: cy, width: YOU, height: YOU }}>You</span>
        <ul>
          {nodes.map(({ row, x, y, above }) => {
            const on = row.occupation_uri === selected;
            const isGoal = row.occupation_uri === goal;
            const answer = answers[row.occupation_uri];
            const states = [isGoal && "your goal", answer === "yes" && "sounds like you", closest.has(row.occupation_uri) && "closest match"].filter(Boolean);
            return (
              <li key={row.occupation_uri} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: x, top: y, zIndex: on ? 2 : 1 }}>
                <button type="button" onClick={() => onSelect(row.occupation_uri)} aria-pressed={on}
                        aria-label={`${row.display_name}, you have ${pct(row.essential_coverage)}% of the core skills${states.length ? `, ${states.join(", ")}` : ""}`}
                        className={`group relative grid place-items-center rounded-full transition duration-200 hover:scale-110 focus-visible:outline-white
                                    ${on ? "scale-110 bg-sun-400 text-ink" : "bg-white text-brand-700"}`}
                        style={{ width: node, height: node }}>
                  <Ring value={row.essential_coverage} size={node - 6} stroke={3.5}><Icon name={CAREER_INFO[row.display_name]?.icon ?? "grid"} className="h-5 w-5" /></Ring>
                  {isGoal && <span className="absolute -top-1.5 -right-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-sun-400"><Icon name="star" className="h-3 w-3 fill-sun-400" /></span>}
                  {answer === "yes" && <span className="absolute -top-1.5 -left-1.5 grid h-5 w-5 animate-pop place-items-center rounded-full bg-hib-500 text-white"><Icon name="heart" className="h-3 w-3 fill-white" /></span>}
                  <span className={`pointer-events-none absolute left-1/2 w-[78px] -translate-x-1/2 text-center text-[11px] leading-tight font-semibold text-white sm:w-32 sm:text-[13px]
                                    ${above ? "bottom-full mb-1.5" : "top-full mt-1.5"}`}>
                    <span className="block group-hover:underline">{row.display_name}</span>
                    {closest.has(row.occupation_uri)
                      ? <span className="text-sun-200">{pct(row.essential_coverage)}%, closest</span>
                      : <span>{pct(row.essential_coverage)}%</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </>}
    </div>
  );
}

/** Evenly spaced dots on a gentle curve between the edges of two circles. */
function trail(x1: number, y1: number, x2: number, y2: number, node: number) {
  const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy) || 1;
  const from = (YOU / 2 + 8) / length, to = 1 - (node / 2 + 11) / length;
  const count = Math.floor((to - from) * length / 12);
  if (count < 1) return [];
  const mx = x1 + dx / 2 - dy * 0.16, my = y1 + dy / 2 + dx * 0.16;
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = from + (to - from) * i / count, u = 1 - t;
    return { x: u * u * x1 + 2 * u * t * mx + t * t * x2, y: u * u * y1 + 2 * u * t * my + t * t * y2 };
  });
}

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

/** One statement at a time with the job title hidden, so students react to the work and not to the name. */
export function MatchGame({ rows, answers, onAnswer, onRestart, onOpen, onClose }: {
  rows: CareerRow[]; answers: Answers; onAnswer: (uri: string, answer: "yes" | "no") => void; onRestart: () => void;
  onOpen: (uri: string) => void; onClose: () => void;
}) {
  const [drag, setDrag] = useState(0);
  const [held, setHeld] = useState(false);
  const startX = useRef(0);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const [revealed, setRevealed] = useState<{ name: string; answer: "yes" | "no" } | null>(null);

  // Step by 3 so that related careers don't come up one after another.
  const turn = (r: CareerRow) => (place(r.display_name) * 3) % 10;
  const deck = rows.filter((r) => CAREER_INFO[r.display_name]).sort((a, b) => turn(a) - turn(b));
  const left = deck.filter((r) => !answers[r.occupation_uri]);
  const card = left[0];
  const done = deck.length - left.length;
  const liked = deck.filter((r) => answers[r.occupation_uri] === "yes").sort((a, b) => b.essential_coverage - a.essential_coverage);

  const finished = !card;
  const wasFinished = useRef(finished);
  useEffect(() => {
    if (finished && !wasFinished.current) resultRef.current?.focus({ preventScroll: true });
    wasFinished.current = finished;
  }, [finished]);

  function answer(value: "yes" | "no") {
    if (!card) return;
    setDrag(0);
    setRevealed({ name: card.display_name, answer: value });
    onAnswer(card.occupation_uri, value);
  }
  function drop() {
    if (!held) return;
    setHeld(false);
    if (Math.abs(drag) > 80) answer(drag > 0 ? "yes" : "no"); else setDrag(0);
  }

  if (!card) return (
    <div className="flex flex-1 flex-col">
      <h2 ref={resultRef} tabIndex={-1} className="display text-2xl outline-none">{liked.length ? "These sound like you" : "Nothing clicked yet"}</h2>
      <p className="mt-1 text-sm text-ink/65">{liked.length ? "Open one to see the job, the pay and the skills." : "That's fine. Look around the map, or play again."}</p>
      <ul className="mt-4 max-h-72 flex-1 space-y-1.5 overflow-auto">
        {liked.map((r) => <li key={r.occupation_uri}>
          <button type="button" onClick={() => onOpen(r.occupation_uri)} className="flex w-full items-center gap-3 rounded-xl bg-paper px-3 py-2.5 text-left font-semibold transition hover:bg-brand-50">
            <Icon name={CAREER_INFO[r.display_name].icon} className="h-5 w-5 text-brand-600" /><span className="flex-1">{r.display_name}</span>
            <Icon name="chevron" className="h-4 w-4 text-ink/45" />
          </button>
        </li>)}
      </ul>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn-ghost flex-1 py-3" onClick={() => { setRevealed(null); onRestart(); }}>Play again</button>
        <button type="button" className="btn-soft flex-1 py-3" onClick={onClose}>Close</button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 className="display text-2xl">Is this you?</h2>
        <button type="button" onClick={onClose} aria-label="Close the match game" className="grid h-10 w-10 place-items-center rounded-full text-ink/60 hover:bg-paper hover:text-ink"><Icon name="x" /></button>
      </div>
      <div className="mt-2 flex gap-1" role="img" aria-label={`Card ${done + 1} of ${deck.length}`}>
        {deck.map((r, i) => <span key={r.occupation_uri} className={`h-1.5 flex-1 rounded-full ${i < done ? "bg-brand-600" : i === done ? "bg-sun-400" : "bg-ink/10"}`} />)}
      </div>
      <div className="relative mx-2 mt-6 min-h-52 flex-1">
        {left.length > 1 && <div aria-hidden className="absolute inset-0 rotate-3 rounded-3xl bg-sun-200" />}
        <div key={card.occupation_uri}
             onPointerDown={(e) => { startX.current = e.clientX; setHeld(true); e.currentTarget.setPointerCapture(e.pointerId); }}
             onPointerMove={(e) => { if (held) setDrag(e.clientX - startX.current); }}
             onPointerUp={drop} onPointerCancel={() => { setHeld(false); setDrag(0); }}
             className={`absolute inset-0 grid cursor-grab touch-pan-y place-items-center rounded-3xl p-6 select-none active:cursor-grabbing
                         ${drag > 80 ? "bg-leaf-100" : drag < -80 ? "bg-hib-100" : "bg-sun-100"} ${held ? "" : "transition duration-200"}`}
             style={{ transform: `translateX(${drag}px) rotate(${drag / 22}deg)` }}>
          <p className="text-center font-display text-xl leading-snug font-bold text-balance" aria-live="polite">{sentence(CAREER_INFO[card.display_name].enjoy)}</p>
        </div>
      </div>
      <p className="mt-5 min-h-10 text-center text-sm text-ink/65" aria-live="polite">
        {revealed ? <>That was <b className="text-ink">{revealed.name}</b>.{revealed.answer === "yes" && " It has a heart on the map now."}</> : "Swipe the card, or use the buttons."}
      </p>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-ghost flex-1 py-3" onClick={() => answer("no")}><Icon name="x" className="h-4 w-4" /> Not me</button>
        <button type="button" className="btn flex-1 py-3" onClick={() => answer("yes")}><Icon name="heart" className="h-4 w-4" /> That's me</button>
      </div>
    </div>
  );
}
