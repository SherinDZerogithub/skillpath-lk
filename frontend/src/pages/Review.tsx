import { useEffect, useState } from "react";
import { api } from "../api";

type Queue = Record<"prerequisites" | "salaries" | "resources" | "reports", Record<string, unknown>[]>;

const SUMMARY: Record<string, (r: Record<string, unknown>) => string> = {
  prerequisites: (r) => `${r.prerequisite_skill_uri} → ${r.dependent_skill_uri} (${r.scope}) — ${r.rationale ?? ""}`,
  salaries: (r) => `${r.job_title} · ${r.experience_level} · Rs. ${r.min_lkr ?? "?"}–${r.max_lkr ?? "?"} · ${r.source_name}`,
  resources: (r) => `${r.title} · ${r.provider}`,
  reports: (r) => `Report #${r.id}: ${r.reason}`,
};

export default function Review() {
  const [q, setQ] = useState<Queue | null>(null);
  const [err, setErr] = useState("");
  const load = () => api<Queue>("/cgu/queue").then(setQ);
  useEffect(() => { load(); }, []);

  const decide = (kind: string, id: unknown, status: string) =>
    api(`/cgu/${kind}/${id}/decision`, { method: "POST", json: { status } }).then(load).catch((e) => setErr(e.message));
  const closeReport = (id: unknown, outcome: string) =>
    api(`/cgu/reports/${id}?outcome=${outcome}`, { method: "POST" }).then(load);

  if (!q) return null;
  return (
    <div className="space-y-4">
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {(Object.keys(q) as (keyof Queue)[]).map((kind) => (
        <section key={kind} className="card">
          <h2 className="h1 mb-3 capitalize">{kind} ({q[kind].length} pending)</h2>
          {q[kind].map((r) => (
            <div key={String(r.id)} className="flex items-center justify-between gap-3 border-t py-2 text-sm">
              <span className="break-all">{SUMMARY[kind](r)}</span>
              <div className="flex shrink-0 gap-2">
                {kind === "reports" ? (<>
                  <button className="btn-ghost" onClick={() => closeReport(r.id, "actioned")}>Actioned</button>
                  <button className="btn-ghost" onClick={() => closeReport(r.id, "dismissed")}>Dismiss</button></>
                ) : (<>
                  <button className="btn-ghost" onClick={() => decide(kind, r.id, "approved")}>Approve</button>
                  <button className="btn-ghost" onClick={() => decide(kind, r.id, "rejected")}>Reject</button></>
                )}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
