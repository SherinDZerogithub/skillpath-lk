import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, qs, Skill } from "../api";

type Row = { occupation_uri: string; display_name: string; essential_coverage: number; missing_essential: number };
type Gap = { essential_coverage: number; have_essential: Skill[]; missing_essential: Skill[]; missing_optional: Skill[] };
type Salary = { experience_level: string; observations: number; median_min_lkr: number | null; median_max_lkr: number | null;
  sources: string[]; sufficient: boolean; includes_demo: boolean };

const lkr = (n: number | null) => (n == null ? "–" : "Rs. " + Math.round(n).toLocaleString("en-LK"));

export default function Careers() {
  const [rows, setRows] = useState<Row[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [gap, setGap] = useState<Gap | null>(null);
  const [salary, setSalary] = useState<Salary[]>([]);
  const nav = useNavigate();

  useEffect(() => { api<Row[]>("/careers/compare").then((r) => { setRows(r); setSel(r[0]?.occupation_uri ?? null); }); }, []);
  useEffect(() => {
    if (!sel) return;
    api<Gap>("/careers/gap" + qs({ occupation_uri: sel })).then(setGap);
    api<Salary[]>("/careers/salary" + qs({ occupation_uri: sel })).then(setSalary);
  }, [sel]);

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <section className="card space-y-1">
        <h2 className="h1 mb-2">Sri Lankan IT careers</h2>
        {rows.map((r) => (
          <button key={r.occupation_uri} onClick={() => setSel(r.occupation_uri)}
                  className={`w-full rounded-lg px-3 py-2 text-left ${sel === r.occupation_uri ? "bg-indigo-50" : "hover:bg-slate-50"}`}>
            <div className="flex justify-between text-sm font-medium"><span>{r.display_name}</span><span>{Math.round(r.essential_coverage * 100)}%</span></div>
            <div className="mt-1 h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-indigo-500" style={{ width: `${r.essential_coverage * 100}%` }} /></div>
          </button>
        ))}
      </section>
      {gap && sel && (
        <section className="card space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="h1">{rows.find((r) => r.occupation_uri === sel)?.display_name}</h2>
            <button className="btn" onClick={() => nav("/roadmap" + qs({ occupation: sel }))}>Plan my learning</button>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Salary in Sri Lanka (CGU-verified)
              {salary.some((s) => s.includes_demo) && <span className="chip ml-2 bg-amber-100 text-amber-900">demo figures, not real</span>}</h3>
            {salary.filter((s) => s.sufficient).length === 0 ? (
              <p className="text-sm text-slate-500">Not enough verified salary evidence for this role yet.</p>
            ) : (
              <table className="text-sm"><tbody>
                {salary.filter((s) => s.sufficient).map((s) => (
                  <tr key={s.experience_level}><td className="pr-4 capitalize">{s.experience_level}</td>
                    <td>{lkr(s.median_min_lkr)} – {lkr(s.median_max_lkr)} / month</td>
                    <td className="pl-4 text-xs text-slate-400">{s.observations} sources: {s.sources.join(", ")}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
          <SkillList title={`You have (${gap.have_essential.length})`} skills={gap.have_essential} tone="green" />
          <SkillList title={`Missing essential skills (${gap.missing_essential.length})`} skills={gap.missing_essential} tone="amber" />
          <SkillList title={`Optional skills to stand out (${gap.missing_optional.length})`} skills={gap.missing_optional.slice(0, 30)} tone="slate" />
        </section>
      )}
    </div>
  );
}

function SkillList({ title, skills, tone }: { title: string; skills: Skill[]; tone: "green" | "amber" | "slate" }) {
  const cls = { green: "bg-emerald-50 text-emerald-800", amber: "bg-amber-50 text-amber-800", slate: "bg-slate-100" }[tone];
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="flex flex-wrap gap-2">{skills.map((s) => <span key={s.uri} className={`chip ${cls}`}>{s.label}</span>)}</div>
    </div>
  );
}
