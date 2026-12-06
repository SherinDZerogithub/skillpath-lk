import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs, Skill } from "../api";
import { CAREER_INFO, Confetti, Icon, PageHeader, Ring, groupOf, useToast } from "../ui";

type Row = { occupation_uri: string; display_name: string; essential_coverage: number; missing_essential: number };
type Gap = { essential_coverage: number; have_essential: Skill[]; missing_essential: Skill[]; missing_optional: Skill[] };
type Salary = { experience_level: string; observations: number; median_min_lkr: number | null; median_max_lkr: number | null;
  sources: string[]; sufficient: boolean; includes_demo: boolean };
type RoadmapStep = { uri: string; label: string; resources: { title: string; url: string }[] }[];

const lkr = (n: number | null) => (n == null ? "–" : "Rs. " + Math.round(n).toLocaleString("en-LK"));

export default function Careers() {
  const [rows, setRows] = useState<Row[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const [salary, setSalary] = useState<Salary[]>([]);
  const [next, setNext] = useState<RoadmapStep>([]);
  const [goal, setGoal] = useState<string | null>(null);
  const [cheer, setCheer] = useState(0);
  const nav = useNavigate();
  const toast = useToast();

  useEffect(() => {
    Promise.all([api<Row[]>("/careers/compare"), api<{ target_occupation_uri: string | null }>("/profile").catch(() => null)]).then(([r, prof]) => {
      setRows(r);
      setGoal(prof?.target_occupation_uri ?? null);
      setSel(prof?.target_occupation_uri ?? r[0]?.occupation_uri ?? null);   // open the student's goal first
    });
  }, []);

  async function toggleGoal(uri: string, name: string) {
    const next = goal === uri ? null : uri;
    setGoal(next);
    try {
      await api("/profile", { method: "PATCH", json: { target_occupation_uri: next } });
      if (next) { setCheer(Date.now()); toast(`${name} is your goal now. Your roadmap starts here.`); }
      else toast("Goal cleared. Pick another whenever you like.", "info");
    } catch (e) { setGoal(goal); toast((e as Error).message, "error"); }
  }
  useEffect(() => {
    if (!sel) return;
    setNext([]);
    api<{ steps: RoadmapStep[] }>("/careers/roadmap" + qs({ occupation_uri: sel, include_optional: false }))
      .then((r) => setNext((r.steps[0] ?? []).slice(0, 3))).catch(() => {});
    api<Gap>("/careers/gap" + qs({ occupation_uri: sel })).then(setGap);
    api<Salary[]>("/careers/salary" + qs({ occupation_uri: sel })).then(setSalary);
  }, [sel]);

  const current = rows.find((r) => r.occupation_uri === sel);
  const info = current ? CAREER_INFO[current.display_name] : undefined;
  const essentialTotal = gap ? gap.have_essential.length + gap.missing_essential.length : 0;

  return (
    <>
      <PageHeader title="Which IT career sounds like you?"
        subtitle="Ten careers in Sri Lanka, explained in plain words. The circles show how many of each career's key skills you already have. Low numbers are normal in first year." />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[340px_1fr]">
        <section className="card p-3 lg:sticky lg:top-24">
          <ol className="max-h-88 space-y-1 overflow-auto lg:max-h-none">
            {rows.map((r, i) => {
              const on = sel === r.occupation_uri;
              return (
                <li key={r.occupation_uri}>
                  <button onClick={() => setSel(r.occupation_uri)} aria-current={on}
                          className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition ${on ? "bg-brand-600 text-white" : "hover:bg-paper"}`}>
                    <Ring value={r.essential_coverage} size={42} stroke={4} tone={on ? "light" : "brand"}>
                      <span className="text-[11px] font-bold">{Math.round(r.essential_coverage * 100)}</span>
                    </Ring>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{r.display_name}</span>
                      <span className={`block text-xs ${on ? "text-white/70" : "text-ink/50"}`}>
                        {r.missing_essential ? `${r.missing_essential} skills to unlock` : "Every key skill unlocked"}
                      </span>
                    </span>
                    {goal === r.occupation_uri && <Icon name="star" className={`h-5 w-5 shrink-0 fill-sun-400 ${on ? "text-sun-300" : "text-sun-500"}`} />}
                    {i === 0 && goal !== r.occupation_uri && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-sun-400 text-ink" : "bg-sun-100 text-sun-700"}`}>Best fit</span>}
                  </button>
                </li>
              );
            })}
            {!rows.length && [0, 1, 2, 3, 4].map((i) => <li key={i} className="h-14 animate-pulse rounded-2xl bg-paper" />)}
          </ol>
        </section>

        {gap && current && (
          <section key={sel} className="card animate-page space-y-7 p-0">
            {/* Hero */}
            <div className="rounded-t-3xl bg-linear-to-br from-brand-50 to-white p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-6">
                <Ring value={gap.essential_coverage} size={112} stroke={10}>
                  <span className="text-center leading-none">
                    <span className="block font-display text-3xl font-bold">{Math.round(gap.essential_coverage * 100)}%</span>
                    <span className="text-[11px] font-semibold text-ink/50">unlocked</span>
                  </span>
                </Ring>
                <div className="min-w-0 flex-1">
                  <h2 className="display flex items-center gap-2 text-3xl">
                    {info && <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-brand-600 shadow-sm"><Icon name={info.icon} className="h-5 w-5" /></span>}
                    {current.display_name}
                  </h2>
                  <p className="mt-1 text-ink/65">
                    {gap.have_essential.length === 0
                      ? "Everyone starts at zero here. Your first matching skill gets this circle moving."
                      : <>You've unlocked <b className="text-ink">{gap.have_essential.length}</b> of {essentialTotal} key skills. Nice start.</>}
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

              {info && (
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
              )}
            </div>

            {/* Salary */}
            <div className="px-6 sm:px-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="font-display text-lg font-bold">Monthly salary in Sri Lanka</h3>
                <span className="text-xs text-ink/50">verified by the CGU</span>
                {salary.some((s) => s.includes_demo) && <span className="chip bg-sun-100 text-sun-700">demo figures, not real</span>}
              </div>
              <SalaryBars rows={salary.filter((s) => s.sufficient)} />
            </div>

            {/* Skill board */}
            <div className="px-6 pb-8 sm:px-8">
              <SkillBoard have={gap.have_essential} missing={gap.missing_essential}
                          onOpen={(uri) => nav("/roadmap" + qs({ occupation: sel!, skill: uri }))} />

              {next.length > 0 && (
                <div className="mt-8">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-bold">Unlock these first</h3>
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
                          ) : <p className="mt-3 text-xs text-ink/45">Resources coming soon</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-8 space-y-2">
                <Drawer title="Skills to unlock" count={gap.missing_essential.length} tone="sun" skills={gap.missing_essential} />
                <Drawer title="Skills you've unlocked" count={gap.have_essential.length} tone="leaf" skills={gap.have_essential} />
                <Drawer title="Nice to have, to stand out" count={gap.missing_optional.length} tone="plain" skills={gap.missing_optional} />
              </div>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function SalaryBars({ rows }: { rows: Salary[] }) {
  if (!rows.length) return <p className="rounded-2xl bg-paper p-4 text-sm text-ink/55">Not enough verified salary evidence for this role yet.</p>;
  const vals = rows.flatMap((r) => [r.median_min_lkr, r.median_max_lkr]).filter((n): n is number => n != null);
  if (!vals.length) return <p className="rounded-2xl bg-paper p-4 text-sm text-ink/55">Not enough verified salary evidence for this role yet.</p>;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || 1;
  const pos = (n: number) => ((n - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  return (
    <div className="space-y-3">
      {rows.map((s) => {
        const a = s.median_min_lkr ?? lo, b = s.median_max_lkr ?? a;
        return (
          <div key={s.experience_level} className="grid grid-cols-[64px_1fr] items-center gap-x-3 gap-y-1 sm:grid-cols-[64px_1fr_210px]">
            <span className="text-sm font-semibold capitalize">{s.experience_level}</span>
            <div className="relative h-8 rounded-full bg-paper" title={`${s.observations} sources: ${s.sources.join(", ")}`}>
              <div className="absolute inset-y-1.5 rounded-full bg-brand-500 transition-all duration-700"
                   style={{ left: `${pos(a)}%`, width: `${Math.max(pos(b) - pos(a), 3)}%` }} />
            </div>
            <span className="col-start-2 text-sm font-semibold sm:col-start-auto">{lkr(a)} to {lkr(b)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Every essential skill is one tile. Owned tiles fill in, so the board fills up as the student learns. */
function SkillBoard({ have, missing, onOpen }: { have: Skill[]; missing: Skill[]; onOpen: (uri: string) => void }) {
  const tiles = [...have.map((s) => ({ ...s, owned: true })), ...missing.map((s) => ({ ...s, owned: false }))];
  const [picked, setPicked] = useState<(typeof tiles)[number] | null>(null);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h3 className="font-display text-lg font-bold">Your skill board</h3>
          <button className="text-sm font-semibold text-brand-600 hover:underline" onClick={() => onOpen("")}>Open as a map</button>
        </div>
        <span className="flex items-center gap-4 text-xs font-medium text-ink/55">
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-leaf-500" />Unlocked</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border-2 border-dashed border-ink/25" />Locked, for now</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" onMouseLeave={() => setPicked(null)}>
        {tiles.map((t, i) => {
          const g = groupOf(t.label);
          return (
            <button key={t.uri} aria-label={`${t.label}: ${t.owned ? "unlocked" : "locked"}`} title={t.label}
                    onMouseEnter={() => setPicked(t)} onFocus={() => setPicked(t)} onClick={() => onOpen(t.uri)}
                    style={{ animationDelay: `${i * 18}ms` }}
                    className={`grid h-9 w-9 animate-pop place-items-center rounded-lg transition hover:scale-110 sm:h-10 sm:w-10
                                ${t.owned ? "bg-leaf-500 text-white" : "border-2 border-dashed border-ink/20 bg-white text-ink/35 hover:border-brand-400 hover:text-brand-600"}
                                ${picked?.uri === t.uri ? "ring-4 ring-ink/15" : ""}`}>
              <Icon name={t.owned ? "check" : picked?.uri === t.uri ? g.icon : "lock"} className="h-4 w-4" />
            </button>
          );
        })}
      </div>
      <p className="mt-3 h-6 text-sm" aria-live="polite">
        {picked
          ? <><b>{picked.label}</b> <span className={picked.owned ? "text-leaf-700" : "text-brand-700"}>{picked.owned ? "is unlocked. Well done." : "is waiting to be unlocked"}</span></>
          : <span className="text-ink/45">Point at a tile to peek, click it to open it on your skill map. {have.length} of {tiles.length} unlocked.</span>}
      </p>
    </div>
  );
}

function Drawer({ title, count, tone, skills }: { title: string; count: number; tone: "sun" | "leaf" | "plain"; skills: Skill[] }) {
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
        {skills.map((s) => <span key={s.uri} className={`rounded-full px-2.5 py-1 text-[13px] font-medium ${chip}`}>{s.label}</span>)}
      </div>
    </details>
  );
}
