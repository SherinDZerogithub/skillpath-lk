import { useState } from "react";
import { EVIDENCE_SOURCES, Icon, SKILL_GROUPS, SkillGroup, groupOf } from "../ui";

export type GardenSkill = { uri: string; label: string; sources: string[]; match: boolean };

/* Same idea as the road on the roadmap page: one dark colour per stretch, so white text stays readable. */
const COLOR: Record<string, string> = { db: "#0369a1", code: "#0e7c74", ai: "#b4500b", platform: "#6b46b5", eng: "#a82a3f", other: "#4b5a73" };
export const gardenColor = (groupId: string) => COLOR[groupId] ?? COLOR.other;
export const isBacked = (sources: string[]) => sources.some((s) => EVIDENCE_SOURCES.has(s));
export const skillName = (label: string) => {
  const name = label.replace(/ \(computer programming\)$/, "");
  return /^[a-z]+([ ,-]|$)/.test(name) ? name[0].toUpperCase() + name.slice(1) : name;   // leaves names like iOS alone
};

const W = 180, H = 214, GROUND = 196;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** One tree per category, one fruit per skill. Fruit spirals outwards, so the tree gets wider as skills are added. */
function Tree({ skills, color, hot, fresh, seedlings }: { skills: GardenSkill[]; color: string; seedlings: boolean; hot: string | null; fresh: string | null }) {
  const n = skills.length, cx = W / 2;
  const gap = Math.min(16, 62 / Math.sqrt(Math.max(n, 1)));
  const fruit = Math.min(9.5, gap * 0.6);
  const crown = gap * Math.sqrt(Math.max(n - 0.5, 0.5)) + fruit + 7;
  const trunk = Math.max(24, 44 - n * 0.6);
  const cy = GROUND - trunk - crown;
  const fork = cy + crown * 0.75;
  const leaf = `color-mix(in srgb, ${color} 20%, white)`, shade = `color-mix(in srgb, ${color} 32%, white)`;
  const puffs = Math.max(9, Math.round(crown / 5.5));
  const puff = (Math.PI * crown) / puffs + 2.5;
  return (
    <svg viewBox={seedlings ? `0 120 ${W} ${H - 120}` : `0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" aria-hidden>
      <path d={`M-0.5,${GROUND + 2} Q${cx},${GROUND - 14} ${W + 0.5},${GROUND + 2} V${H + 1} H-0.5 Z`} fill="#bfe6cd" />
      {[22, 41, 138, 160].map((x, i) => <path key={x} d={`M${x},${GROUND + 7 - (i % 2) * 3} q-1,-6 -4,-8 M${x},${GROUND + 7 - (i % 2) * 3} q1,-6 4,-8`} fill="none" stroke="#6fb98a" strokeWidth={1.8} strokeLinecap="round" />)}
      <g className="garden-tree">
        {n === 0 ? (
          <g fill="none" stroke="#7fb894" strokeWidth={3} strokeLinecap="round">
            <path d={`M${cx},${GROUND - 4} v-22`} />
            <path d={`M${cx},${GROUND - 24} q-3,-13 -17,-13 q2,13 17,13 M${cx},${GROUND - 18} q3,-13 17,-13 q-2,13 -17,13`} fill="#cdeedb" strokeLinejoin="round" />
          </g>
        ) : <>
          <path d={`M${cx - 6},${GROUND - 3} Q${cx - 2},${fork + trunk / 2} ${cx - 2.5},${fork} h5 Q${cx + 2},${fork + trunk / 2} ${cx + 6},${GROUND - 3} Z`} fill="#8a6a4f" />
          {[shade, leaf].map((fill, layer) => (
            <g key={fill} fill={fill} transform={layer ? undefined : "translate(0 4)"}>
              <circle cx={cx} cy={cy} r={crown - puff * 0.4} />
              {Array.from({ length: puffs }, (_, i) => {
                const a = (i / puffs) * Math.PI * 2;
                return <circle key={i} cx={cx + Math.cos(a) * (crown - puff * 0.55)} cy={cy + Math.sin(a) * (crown - puff * 0.55)} r={puff * 0.8} />;
              })}
            </g>
          ))}
          {skills.map((s, i) => {
            const r = gap * Math.sqrt(i + 0.5), a = i * GOLDEN - Math.PI / 2;
            const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
            return { s, x, y };
          }).map(({ s, x, y }, i, all) => (
            <g key={s.uri}>
              {i === 0 && all.map((b) => <path key={b.s.uri} d={`M${cx},${fork} Q${cx},${(fork + b.y) / 2} ${b.x},${b.y}`} fill="none" stroke="#8a6a4f" strokeOpacity={0.45} strokeWidth={1.8} />)}
              <circle cx={x} cy={y} r={hot === s.uri ? fruit * 1.5 : fruit} className={fresh === s.uri ? "garden-fresh" : undefined}
                      fill={isBacked(s.sources) ? color : "white"} stroke={hot === s.uri ? "#f5b82e" : isBacked(s.sources) ? "white" : color}
                      strokeWidth={hot === s.uri ? 3 : isBacked(s.sources) ? 1.5 : 2} opacity={s.match ? 1 : 0.15}
                      style={{ transition: "r 160ms, opacity 200ms" }}>
                <title>{`${skillName(s.label)}${isBacked(s.sources) ? "" : " (self-reported)"}`}</title>
              </circle>
            </g>
          ))}
        </>}
      </g>
    </svg>
  );
}

export default function SkillGarden({ skills, selected, onSelect, hot, fresh }: {
  skills: GardenSkill[]; selected: string; onSelect: (groupId: string) => void; hot: string | null; fresh: string | null;
}) {
  return (
    <div className="grid grid-cols-3 gap-y-4 lg:grid-cols-6" role="group" aria-label="Skill categories">
      {SKILL_GROUPS.map((g, i) => {
        const mine = skills.filter((s) => groupOf(s.label).id === g.id);
        const matching = mine.filter((s) => s.match).length;
        const on = selected === g.id;
        return (
          <button key={g.id} type="button" aria-pressed={on} onClick={() => onSelect(g.id)}
                  aria-label={`${g.name}: ${matching} ${matching === 1 ? "skill" : "skills"}, ${mine.filter((s) => s.match && isBacked(s.sources)).length} backed by evidence`}
                  className="garden-plot group relative flex min-w-0 flex-col justify-end focus-visible:z-10" style={{ ["--i" as string]: i }}>
            <Tree skills={mine} color={gardenColor(g.id)} hot={hot} fresh={fresh} seedlings={skills.length === 0} />
            <span className={`relative flex h-14 flex-col items-center justify-center gap-0.5 px-1 sm:h-12 sm:flex-row text-white transition group-hover:brightness-110 sm:gap-2 ${i % 3 === 0 ? "max-lg:rounded-l-full" : ""} ${i % 3 === 2 ? "max-lg:rounded-r-full" : ""} ${i === 0 ? "lg:rounded-l-full" : ""} ${i === 5 ? "lg:rounded-r-full" : ""}`}
                  style={{ background: gardenColor(g.id) }}>
              <span className="max-w-full truncate font-display text-[13px] font-bold sm:text-base">{g.name}</span>
              <span className={`grid h-5 min-w-6 shrink-0 sm:h-6 place-items-center rounded-full px-1 text-xs font-bold ${on ? "bg-sun-400 text-ink" : "bg-white/20"}`}>{matching}</span>
            </span>
            <span aria-hidden className={`mx-auto h-0 w-0 border-x-[9px] border-t-[9px] border-x-transparent transition ${on ? "" : "opacity-0"}`} style={{ borderTopColor: gardenColor(g.id) }} />
          </button>
        );
      })}
    </div>
  );
}

/** Every skill on the selected tree, ready to inspect or remove. */
export function Basket({ group, skills, fresh, filtered, sourceLabel, onHover, onRemove }: {
  group: SkillGroup; skills: (GardenSkill & { roadmap: boolean })[]; fresh: string | null; filtered: boolean; sourceLabel: (source: string) => string;
  onHover: (uri: string | null) => void; onRemove: (uri: string, label: string) => void;
}) {
  const PREVIEW = 14;
  const [open, setOpen] = useState(false);
  const color = gardenColor(group.id);
  const sorted = [...skills].sort((a, b) => Number(b.uri === fresh) - Number(a.uri === fresh)
    || Number(isBacked(b.sources)) - Number(isBacked(a.sources)) || a.label.localeCompare(b.label));
  const long = sorted.length > PREVIEW + 2;
  const list = open || !long ? sorted : sorted.slice(0, PREVIEW);
  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ background: color }}><Icon name={group.icon} className="h-6 w-6" /></span>
        <div>
          <h2 className="font-display text-xl font-bold">{group.name}</h2>
          <p className="text-sm text-ink/60">{skills.length === 0 ? filtered ? "None from this source" : "Nothing here yet" : `${skills.filter((s) => isBacked(s.sources)).length} of ${skills.length} backed by evidence`}</p>
        </div>
      </div>
      {skills.length === 0 ? <p className="rounded-2xl border border-dashed border-ink/20 p-4 text-sm text-ink/60">{filtered ? "Pick another tree, or switch the filter back to All." : "Add a skill above and this tree starts to grow."}</p> : (
        <ul className="flex flex-wrap gap-2">
          {list.map((s) => {
            const backed = isBacked(s.sources), from = s.sources.map(sourceLabel).join(", ");
            return (
              <li key={s.uri} onMouseEnter={() => onHover(s.uri)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(s.uri)} onBlur={() => onHover(null)}
                  title={backed ? `Found in: ${from}` : s.roadmap ? "You marked this done on your roadmap. Import a certificate or GitHub project to back it up." : from}
                  className={`flex max-w-full items-center gap-2 rounded-2xl border py-1.5 pr-1.5 pl-2.5 text-sm font-medium transition hover:-translate-y-0.5 hover:shadow-md ${fresh === s.uri ? "animate-pop ring-2 ring-sun-400" : ""} ${backed ? "" : "border-dashed bg-white"}`}
                  style={{ borderColor: `${color}${backed ? "30" : "70"}`, background: backed ? `${color}12` : undefined }}>
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-white" style={{ borderColor: color, background: backed ? color : "white" }}>
                  {backed && <Icon name="check" className="h-3 w-3" />}
                </span>
                <span className="min-w-0">{skillName(s.label)}<span className="sr-only">{backed ? `, found in ${from}` : ", self-reported"}</span></span>
                <button aria-label={`Remove ${s.label}`} onClick={() => { onHover(null); onRemove(s.uri, s.label); }}
                        className="hit-44 grid h-6 w-6 shrink-0 place-items-center rounded-full text-ink/40 transition hover:bg-hib-50 hover:text-hib-700">
                  <Icon name="x" className="h-3 w-3" />
                </button>
              </li>
            );
          })}
          {long && <li><button className="rounded-2xl px-3 py-2 text-sm font-semibold hover:underline" style={{ color }} onClick={() => setOpen(!open)}>
            {open ? "Show fewer" : `${sorted.length - PREVIEW} more`}</button></li>}
        </ul>
      )}
    </div>
  );
}
