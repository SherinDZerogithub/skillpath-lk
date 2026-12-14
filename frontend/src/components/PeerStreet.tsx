import { useState } from "react";
import { AVATAR, AvatarColour, Icon, Spinner, groupOf } from "../ui";
import { gardenColor, skillName } from "./SkillGarden";

export type Tutor = { name: string; department: string | null; avatar_colour: AvatarColour; students_taught: number; sessions_completed: number };
export type Listing = { id: number; title: string; description: string; price_lkr: number; mode: string; skill_label: string;
  skill_profile_source: string | null; area_label: string | null; distance_km: number | null; tutor: Tutor };
export type Popular = { tutors: (Tutor & { skills: string[]; listing_ids: number[]; is_me: boolean })[];
  me: { students_taught: number; sessions_completed: number } };

export const MODE: Record<string, string> = { online: "Online", in_person: "In person", both: "Online or in person" };
/** From this many different students on, a tutor gets the Popular tag. */
const POPULAR_FROM = 5;
const SLOTS = 5;
const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

const ROAD = ["#0e7c74", "#0369a1", "#b4500b", "#6b46b5", "#a82a3f"];
const SHIRT: Record<AvatarColour, string> = { sun: "#f5b82e", brand: "#0e7c74", hib: "#e0475f", leaf: "#2e9e5b", sky: "#0ea5e9" };
const SHIRTS = ["#36a091", "#f5b82e", "#ea6a7f", "#38a3d8", "#8b6fd0", "#2e9e5b", "#e08a3c"];
const SKIN = ["#8d5b3f", "#a8714e", "#c08a63", "#74482f"], HAIR = "#2b2320";

/** A small person standing on (x, y). Students are seen from behind, the tutor faces them. */
function Person({ x, y, size, shirt, i = 0, face = false }: { x: number; y: number; size: number; shirt: string; i?: number; face?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <path d="M-10,0 V-12 a10,10 0 0 1 20,0 V0 Z" fill={shirt} stroke="white" strokeWidth={1.5} />
      <circle cy={-28} r={8} fill={face ? SKIN[i % SKIN.length] : HAIR} stroke="white" strokeWidth={1.5} />
      {face ? <>
        <path d="M-8,-29 a8,8 0 0 1 16,0 q-5,-4 -8,-4 t-8,4z" fill={HAIR} />
        <circle cx={-2.8} cy={-27} r={1} fill={HAIR} /><circle cx={2.8} cy={-27} r={1} fill={HAIR} />
        <path d="M-2.6,-24 q2.6,2.4 5.2,0" fill="none" stroke={HAIR} strokeWidth={1.1} strokeLinecap="round" />
      </> : i % 3 === 1 && <circle cy={-37} r={3.4} fill={HAIR} stroke="white" strokeWidth={1} />}
    </g>
  );
}

const TREES = [[52, 1], [104, 0.75], [134, 0.5]];

/** A market stall with its tutor behind the counter and one person in the crowd per student taught. */
function Stall({ color = "#4b5a73", tutor, plan = false }: { color?: string; tutor?: Tutor; plan?: boolean }) {
  const CROWD = 14;
  const crowd = Math.min(tutor?.students_taught ?? 0, CROWD);
  const back = crowd > 6 ? Math.ceil(crowd / 2) : 0, front = crowd - back;
  const row = (n: number, gap: number) => Array.from({ length: n }, (_, i) => 90 + (i - (n - 1) / 2) * gap);
  return (
    <svg viewBox="0 0 180 176" className="block h-auto w-full" aria-hidden>
      <path d="M-0.5,152 Q90,136 180.5,152 V177 H-0.5 Z" fill="#bfe6cd" />
      {!tutor && !plan ? TREES.map(([x, s]) => (
        <g key={x} transform={`translate(${x} 150) scale(${s})`}>
          <path d="M0,0 v-34" stroke="#8a6a4f" strokeWidth={6} strokeLinecap="round" />
          <circle cy={-48} r={24} fill="#a3dcba" /><circle cx={-13} cy={-36} r={14} fill="#a3dcba" /><circle cx={14} cy={-37} r={13} fill="#a3dcba" />
        </g>
      )) : (
        <g opacity={plan ? 0.6 : 1}>
          <path d="M34,44 V148 M146,44 V148" stroke="#8a6a4f" strokeWidth={5} strokeLinecap="round" />
          {tutor && <Person x={90} y={116} size={1.35} shirt={SHIRT[tutor.avatar_colour] ?? SHIRT.sun} i={tutor.name.length} face />}
          <rect x={30} y={108} width={120} height={38} rx={5} fill={plan ? "white" : color} stroke={color} strokeWidth={2} strokeDasharray={plan ? "6 5" : undefined} />
          {!plan && <rect x={26} y={104} width={128} height={9} rx={4.5} fill="#8a6a4f" />}
          {Array.from({ length: 7 }, (_, i) => (
            <path key={i} d={`M${20 + i * 20},22 h20 v24 a10,10 0 0 1 -20,0 z`} fill={i % 2 ? "white" : color} stroke={color} strokeWidth={1.5} />
          ))}
          <rect x={17} y={16} width={146} height={9} rx={4.5} fill={color} />
        </g>
      )}
      {row(back, 21).map((x, i) => <Person key={`b${i}`} x={x} y={162} size={0.78} shirt={SHIRTS[(i * 3 + 1) % SHIRTS.length]} i={i + 1} />)}
      {row(front, front > 6 ? 21 : 24).map((x, i) => <Person key={`f${i}`} x={x + (back ? 8 : 0)} y={175} size={0.86} shirt={SHIRTS[(i * 2) % SHIRTS.length]} i={i} />)}
    </svg>
  );
}

/** The street at the top of the page: the tutors most students have learned from, and a free spot for you. */
export function PopularStreet({ popular, selected, onSelect, onOffer }: {
  popular: Popular; selected: number[] | null; onSelect: (listingIds: number[] | null) => void; onOffer: (opener: HTMLElement) => void;
}) {
  const tutors = popular.tutors.slice(0, SLOTS);
  const showMine = !tutors.some((t) => t.is_me) && tutors.length < SLOTS;
  const started = tutors.some((t) => t.students_taught > 0);
  const trees = SLOTS - tutors.length - Number(showMine);
  const ends = (i: number) => `${i === 0 ? "rounded-l-full" : ""} ${i === SLOTS - 1 ? "rounded-r-full" : ""}`;
  return (
    <section className="relative mb-8 overflow-hidden rounded-3xl border border-ink/8 bg-linear-to-b from-sun-200 via-sun-50 to-white pt-5 pb-4 sm:pt-6" aria-labelledby="street-title">
      <div className="px-4 sm:px-6">
        <h2 id="street-title" className="font-display text-2xl font-bold">Who students are learning from</h2>
        <p className="mt-1 max-w-xl text-sm text-ink/70">
          {started ? "Everyone in the crowd is a different student who finished a session with that tutor. Pick a stall to see what they teach."
            : tutors.length ? "These stalls are open and waiting for their first student. Finish a session and you join the crowd."
            : "The street is empty. Offer a session, and each student who finishes it joins the crowd at your stall."}
        </p>
      </div>
      <div className="overflow-x-auto px-4 pt-4 sm:px-6">
        <ul className="grid min-w-[680px] grid-cols-5 pb-3">
          {tutors.map((t, i) => {
            const on = !!selected && selected[0] === t.listing_ids[0];
            const body = <>
              <Stall color={ROAD[i]} tutor={t} />
              <span className={`flex h-16 flex-col items-center justify-center px-2 text-center text-white transition group-hover:brightness-110 ${ends(i)}`} style={{ background: ROAD[i] }}>
                <span className="flex max-w-full items-center gap-1.5 font-display text-base font-bold">
                  {i === 0 && t.students_taught > 0 && <Icon name="trophy" className="h-4 w-4 shrink-0 text-sun-300" />}<span className="truncate">{t.is_me ? "You" : t.name}</span>
                </span>
                <span className="text-xs font-semibold text-white/90">{t.students_taught ? `${students(t.students_taught)} taught` : "No students yet"}</span>
              </span>
              <span aria-hidden className={`mx-auto block h-0 w-0 border-x-[9px] border-t-[9px] border-x-transparent ${on ? "" : "opacity-0"}`} style={{ borderTopColor: ROAD[i] }} />
              <span className="mt-1 line-clamp-2 px-2 text-center text-xs text-ink/65">{t.skills.slice(0, 2).map(skillName).join(", ")}{t.skills.length > 2 ? ` and ${t.skills.length - 2} more` : ""}</span>
            </>;
            return <li key={t.listing_ids[0]} className="min-w-0">
              {t.is_me ? body
                : <button type="button" aria-pressed={on} onClick={() => onSelect(on ? null : t.listing_ids)} className="group block w-full">{body}</button>}
            </li>;
          })}
          {showMine && <li className="min-w-0">
            <button type="button" onClick={(e) => onOffer(e.currentTarget)} className="group block w-full">
              <Stall plan />
              <span className={`flex h-16 flex-col items-center justify-center bg-ink px-2 text-white transition group-hover:bg-brand-800 ${ends(tutors.length)}`}>
                <span className="flex items-center gap-1.5 font-display text-base font-bold"><Icon name="plus" className="h-4 w-4 text-sun-400" />Your stall</span>
                <span className="text-xs font-semibold text-white/80">Offer a session</span>
              </span>
            </button>
          </li>}
          {Array.from({ length: trees }, (_, k) => SLOTS - trees + k).map((i) => (
            <li key={i} role="presentation" aria-hidden className="min-w-0">
              <Stall />
              <span className={`flex h-16 items-center bg-[#4b5a73] ${ends(i)}`}><span className="w-full border-t-2 border-dashed border-white/60" /></span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const SOURCE: Record<string, string> = { github: "GitHub", linkedin: "LinkedIn", certificate: "a certificate" };

/** One session, dressed as a stall in the colour of its skill category. */
export function StallCard({ l, allowPaid, paymentNotice, request, pending, onRequest, onChat, onReport }: {
  l: Listing; allowPaid: boolean; paymentNotice: string; request?: { status: string }; pending: boolean;
  onRequest: (opener: HTMLElement) => void; onChat: (opener: HTMLElement) => void; onReport: (reason: string) => Promise<boolean>;
}) {
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const [payInfo, setPayInfo] = useState(false);
  const group = groupOf(l.skill_label), color = gardenColor(group.id);
  const paid = allowPaid && l.price_lkr > 0;
  const n = l.tutor.students_taught, shown = Math.min(n, 7), crowdWidth = Math.max(shown, 1) * 17 + 8;
  return (
    <article className="flex flex-col overflow-hidden rounded-3xl border border-ink/8 bg-white shadow-[0_12px_32px_-18px_rgba(23,35,59,.25)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-16px_rgba(23,35,59,.3)]">
      <div aria-hidden style={{ background: color }} className="h-2.5" />
      <div aria-hidden className="flex">{Array.from({ length: 11 }, (_, i) => (
        <span key={i} className="h-6 flex-1 rounded-b-full border border-t-0" style={{ borderColor: color, background: i % 2 ? "white" : color }} />
      ))}</div>
      <div className="flex flex-1 flex-col gap-3 p-5 pt-4">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: color }}><Icon name={group.icon} /></span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg leading-snug font-bold break-words">{l.title}</h3>
            <p className="text-sm font-semibold" style={{ color }}>{skillName(l.skill_label)}</p>
          </div>
          <div className="flex shrink-0 items-center">
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${paid ? "bg-ink text-white" : "bg-leaf-100 text-leaf-700"}`}>{paid ? `Rs. ${l.price_lkr.toLocaleString("en-LK")}` : "Free"}</span>
            {paid && <button type="button" aria-label="Payment information" aria-expanded={payInfo} className="hit-44 grid h-7 w-7 place-items-center rounded-full text-ink/50 hover:bg-paper" onClick={() => setPayInfo(!payInfo)}><Icon name="info" className="h-4 w-4" /></button>}
          </div>
        </div>
        {paid && payInfo && <p className="text-xs text-ink/60">{paymentNotice}</p>}
        <p className="text-sm break-words text-ink/70">{l.description}</p>
        <div className="flex flex-wrap gap-1.5">
          <span className="chip">{MODE[l.mode] ?? l.mode.replace("_", " ")}</span>
          {l.mode !== "online" && l.distance_km != null && <span className="chip"><Icon name="pin" className="h-3 w-3" />{l.distance_km} km, {l.area_label}</span>}
          {l.skill_profile_source && <span className="chip">{l.skill_profile_source === "manual" ? "Skill added by tutor" : `Skill found in ${SOURCE[l.skill_profile_source] ?? l.skill_profile_source}`}</span>}
        </div>

        <div className="mt-auto rounded-2xl p-3" style={{ background: `${color}10` }}>
          <div className="flex items-center gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${AVATAR[l.tutor.avatar_colour]}`}>{l.tutor.name[0]?.toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{l.tutor.name}</p>
              {l.tutor.department && <p className="truncate text-xs text-ink/60">{l.tutor.department}</p>}
            </div>
            {n >= POPULAR_FROM && <span className="flex shrink-0 items-center gap-1 rounded-full bg-sun-400 px-2.5 py-1 text-xs font-bold text-ink"><Icon name="star" className="h-3.5 w-3.5" />Popular</span>}
          </div>
          <div className="mt-2.5 flex items-end gap-2.5">
            <svg aria-hidden viewBox={`0 0 ${crowdWidth} 34`} width={crowdWidth} height={34} className="shrink-0">
              {n === 0 ? <path d="M4,33 v-9 a8.5,8.5 0 0 1 17,0 v9 z M12.5,3 a5,5 0 1 0 0.01,0" fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="3 2.5" />
                : Array.from({ length: shown }, (_, i) => <Person key={i} x={12.5 + i * 17} y={33} size={0.8} shirt={SHIRTS[(i * 2 + l.id) % SHIRTS.length]} i={i * 2} />)}
            </svg>
            <p className="min-w-0 pb-0.5 text-xs leading-snug text-ink/70">{n === 0 ? `Be the first to learn from ${l.tutor.name}` : <><b className="text-sm text-ink">{students(n)}</b> learned from {l.tutor.name}</>}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {request ? <>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold ${request.status === "accepted" ? "bg-brand-100 text-brand-800" : "bg-brand-50 text-brand-700"}`}><Icon name="check" className="h-4 w-4" /> {request.status === "accepted" ? "Accepted" : "Requested"}</span>
            <button className="rounded-full px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50" onClick={(e) => onChat(e.currentTarget)}>Open chat</button>
          </> : <button className="btn" disabled={pending} onClick={(e) => onRequest(e.currentTarget)}>{pending && <Spinner />} Request a session</button>}
          <button className="ml-auto rounded-full px-3 py-2 text-sm font-medium text-ink/55 hover:text-hib-700" aria-expanded={reporting} onClick={() => { setReporting(!reporting); setReason(""); }}>Report</button>
        </div>
        {reporting && <form className="flex animate-page gap-2" onSubmit={(e) => { e.preventDefault(); void onReport(reason).then((ok) => { if (ok) { setReporting(false); setReason(""); } }); }}>
          <input autoFocus className="input" aria-label="What's wrong with this listing?" placeholder="What's wrong with it?" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn-ghost shrink-0" disabled={!reason.trim()}>Send report</button>
        </form>}
      </div>
    </article>
  );
}
