import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, Career, qs } from "../api";

type Resource = { title: string; provider: string; url: string; is_local: boolean; cost_lkr: number | null };
type Step = { uri: string; label: string; resources: Resource[] }[];
type Roadmap = { essential_coverage: number; ordered_by_prerequisites: boolean; steps: Step[] };
type Status = "not_started" | "in_progress" | "completed";
const NEXT: Record<Status, Status> = { not_started: "in_progress", in_progress: "completed", completed: "not_started" };
const LABEL: Record<Status, string> = { not_started: "Not started", in_progress: "In progress", completed: "Done" };

export default function RoadmapPage() {
  const [params, setParams] = useSearchParams();
  const [careers, setCareers] = useState<Career[]>([]);
  const occ = params.get("occupation") ?? careers[0]?.uri;
  const [rm, setRm] = useState<Roadmap | null>(null);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [optional, setOptional] = useState(false);

  useEffect(() => { api<Career[]>("/careers").then(setCareers); }, []);
  const load = () => {
    if (!occ) return;
    api<Roadmap>("/careers/roadmap" + qs({ occupation_uri: occ, include_optional: optional })).then(setRm);
    api<Record<string, Status>>("/profile/milestones" + qs({ occupation_uri: occ })).then(setStatus);
  };
  useEffect(load, [occ, optional]);

  async function advance(uri: string) {
    const s = NEXT[status[uri] ?? "not_started"];
    await api("/profile/milestones", { method: "PUT", json: { occupation_uri: occ, skill_uri: uri, status: s } });
    load(); // completed skills join the profile, so the roadmap recalculates
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3">
        <select className="input max-w-xs" value={occ ?? ""} onChange={(e) => setParams({ occupation: e.target.value })}>
          {careers.map((c) => <option key={c.uri} value={c.uri}>{c.display_name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={optional} onChange={(e) => setOptional(e.target.checked)} /> include optional skills
        </label>
        {rm && <span className="text-sm text-slate-500">Essential coverage {Math.round(rm.essential_coverage * 100)}%</span>}
      </div>
      {rm && !rm.ordered_by_prerequisites && rm.steps.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          No CGU-approved prerequisites cover these skills yet, so they are shown without a learning order.
        </p>
      )}
      {rm?.steps.map((step, i) => (
        <section key={i} className="card">
          <h3 className="mb-3 text-sm font-semibold text-indigo-700">Step {i + 1}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {step.map((s) => {
              const st = status[s.uri] ?? "not_started";
              return (
                <div key={s.uri} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium">{s.label}</span>
                    <button className="btn-ghost text-xs" onClick={() => advance(s.uri)}>{LABEL[st]}</button>
                  </div>
                  {s.resources.map((r) => (
                    <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="mt-2 block text-xs text-indigo-600 hover:underline">
                      {r.title} · {r.provider}{r.is_local ? " (Sri Lanka)" : ""}
                    </a>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {rm && rm.steps.length === 0 && <p className="card text-sm">You already have every required skill for this role.</p>}
    </div>
  );
}
