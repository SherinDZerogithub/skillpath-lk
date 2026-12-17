import { useEffect, useRef, useState } from "react";
import { api, ApiError, getToken } from "../api";
import { ExternalLink, PageHeader, linkHost, useToast } from "../ui";

type Item = Record<string, any>;
type Kind = "prerequisites" | "salaries" | "resources" | "reports";
type Tab = Kind | "history";
type Queue = Record<Kind, Item[]>;
type Action = { key: string; kind: Kind; id: number; status?: "approved" | "rejected"; reason: string; listingId?: number; outcome?: "actioned" | "dismissed" };
type HistoryRow = { id: number; kind: string; status: string; summary: string; reason: string | null; reviewer_name: string; created_at: string | null };
const val = (v: unknown) => v == null || v === "" ? "—" : String(v);
const lkr = (v: unknown) => v == null ? "—" : `Rs. ${Number(v).toLocaleString("en-LK")}`;

export default function Review({ embedded = false }: { embedded?: boolean }) {
  const [q, setQ] = useState<Queue | null>(null);
  const [tab, setTab] = useState<Tab>("prerequisites");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [confirm, setConfirm] = useState<{ key: string; action: Omit<Action, "key"> } | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [hidden, setHidden] = useState<string[]>([]);
  const [cardErr, setCardErr] = useState<Record<string, string>>({});
  const toast = useToast();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, Action>());
  const load = () => api<Queue>("/cgu/queue").then((data) => { setQ(data); setErr(""); }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);
  useEffect(() => { api<HistoryRow[]>("/cgu/history?limit=50").then(setHistory).catch(() => setHistory([])); }, [q]);
  const send = async (a: Action) => {
    pending.current.delete(a.key); timers.current.delete(a.key);
    try {
      if (a.status) await api(`/cgu/${a.kind}/${a.id}/decision`, { method: "POST", json: { status: a.status, reason: a.reason || null } });
      else if (a.outcome === "actioned") {
        // Hide first; only close the report once the listing is actually hidden.
        if (a.listingId) await api(`/cgu/listings/${a.listingId}/hide`, { method: "POST", json: { reason: a.reason } });
        await api(`/cgu/reports/${a.id}?outcome=actioned`, { method: "POST" });
      } else await api(`/cgu/reports/${a.id}?outcome=dismissed`, { method: "POST" });
      setReasons(({ [a.key]: _, ...rest }) => rest);
      toast(a.status === "approved" ? "Approved" : a.status === "rejected" ? "Rejected" : a.outcome === "actioned" ? (a.listingId ? "Listing hidden" : "Report closed") : "Report dismissed"); await load();
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 ? "Someone else already decided this." : (e as Error).message;
      if (e instanceof ApiError && e.status === 409) toast(msg, "info");
      // Bring the card back with its confirm panel and reason so the reviewer can retry.
      setCardErr((v) => ({ ...v, [a.key]: msg }));
      setConfirm({ key: a.key, action: { kind: a.kind, id: a.id, status: a.status, outcome: a.outcome, listingId: a.listingId, reason: a.reason } });
      setHidden((v) => v.filter((x) => x !== a.key));
      await load();
    }
  };
  useEffect(() => {
    const flush = () => {
      const token = getToken();
      pending.current.forEach((a) => {
        const base = location.origin + "/api";
        const request = (path: string, body?: unknown) => fetch(base + path, { method: "POST", keepalive: true, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
        if (a.status) void request(`/cgu/${a.kind}/${a.id}/decision`, { status: a.status, reason: a.reason || null });
        else if (a.outcome === "actioned" && a.listingId) void request(`/cgu/listings/${a.listingId}/hide`, { reason: a.reason }).then((res) => { if (res.ok) void request(`/cgu/reports/${a.id}?outcome=actioned`); });
        else if (a.outcome === "actioned") void request(`/cgu/reports/${a.id}?outcome=actioned`);
        else void request(`/cgu/reports/${a.id}?outcome=dismissed`);
      });
    };
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, []);
  const queue = (action: Omit<Action, "key">) => {
    const key = `${action.kind}:${action.id}`;
    if (pending.current.has(key)) return;
    const full = { ...action, key };
    setCardErr(({ [key]: _, ...rest }) => rest);
    setHidden((v) => [...v, key]);
    pending.current.set(key, full);
    const timer = setTimeout(() => { void send(full); }, 7000);
    timers.current.set(key, timer);
    toast("Decision queued. Still sending in 7 seconds.", "info", { label: "Undo", run: () => { clearTimeout(timer); timers.current.delete(key); pending.current.delete(key); setHidden((v) => v.filter((x) => x !== key)); toast("Decision cancelled", "info"); } });
  };
  const openConfirm = (kind: Kind, id: number, status?: "approved" | "rejected", outcome?: "actioned" | "dismissed", listingId?: number) => {
    const key = `${kind}:${id}`;
    setConfirm({ key, action: { kind, id, status, outcome, listingId, reason: reasons[key]?.trim() ?? "" } });
  };
  if (loading && !q) return <div className="space-y-4">{!embedded && <PageHeader title="CGU review" subtitle="Review items before they reach students." />}<div role="status" aria-label="Loading review queue" className="card animate-pulse space-y-4">{[0,1,2].map((i) => <div key={i} className="space-y-2 border-b border-ink/10 pb-4"><div className="h-5 w-1/3 rounded bg-ink/10"/><div className="h-4 w-2/3 rounded bg-ink/10"/><div className="h-10 w-full rounded bg-ink/5"/></div>)}</div></div>;
  if (!q) return <div className="space-y-4">{!embedded && <PageHeader title="CGU review" subtitle="Review items before they reach students." />}{err && <div className="rounded-2xl bg-hib-50 p-3 text-sm text-hib-700" role="alert">{err}</div>}<button className="btn" onClick={() => { setLoading(true); load(); }}>Retry</button></div>;
  return <div className="space-y-4">
    {!embedded && <PageHeader title="CGU review" subtitle="Approve or reject submissions before they reach students." />}
    {err && <p className="rounded-2xl bg-hib-50 p-3 text-sm text-hib-700" role="alert">{err}</p>}
    <div role="tablist" aria-label="CGU review queues" className="flex flex-wrap gap-2">{(["prerequisites", "salaries", "resources", "reports", "history"] as Tab[]).map((kind) => <button key={kind} role="tab" aria-selected={tab === kind} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === kind ? "bg-ink text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`} onClick={() => setTab(kind)}>{kind === "prerequisites" ? "Prerequisites" : kind === "salaries" ? "Salaries" : kind === "resources" ? "Resources" : kind === "reports" ? "Reports" : "Recent decisions"}{kind !== "history" && <span className="ml-2 rounded-full bg-paper px-2 py-0.5 text-xs text-ink">{q[kind].length}</span>}</button>)}</div>
    {tab !== "history" && <section className="card">
      <h2 className="h1 mb-3 flex items-center gap-2 capitalize">{tab}<span className="rounded-full bg-paper px-2.5 py-0.5 text-xs">{q[tab].length} pending</span></h2>
      {q[tab].length === 0 && <p className="text-sm text-ink/55">Nothing is waiting for review.</p>}
      {q[tab].filter((r) => !hidden.includes(`${tab}:${r.id}`)).map((r) => {
        const kind: Kind = tab;
        const key = `${kind}:${r.id}`; const pendingAction = confirm?.key === key ? confirm.action : null;
        const hiding = pendingAction?.outcome === "actioned" && !!pendingAction.listingId;
        const required = pendingAction?.status === "rejected" || hiding;
        return <article key={r.id} className="border-t border-ink/8 py-4 text-sm transition-all duration-300">
        {kind === "prerequisites" && <><h3 className="font-semibold">Learn <strong>{val(r.prerequisite_label)}</strong> before <strong>{val(r.dependent_label)}</strong></h3><span className="my-2 inline-block rounded-full bg-brand-50 px-2 py-1 text-xs">{val(r.scope_label)}</span><p>{val(r.rationale)}</p><p className="mt-1 text-xs">Evidence location: {val(r.evidence_location)}</p>{r.evidence_url && <p><ExternalLink url={r.evidence_url}>Open evidence</ExternalLink></p>}</>}
        {kind === "salaries" && <><h3 className="font-semibold">{val(r.job_title)} {r.is_demo && <b className="text-red-700">DEMO</b>}</h3><p>{val(r.occupation_display_name)} · {val(r.experience_level)}</p><p className="font-semibold">{lkr(r.min_lkr)} – {lkr(r.max_lkr)} {val(r.period)}, {val(r.gross_or_net)}</p><p>{val(r.method)} · {val(r.observation_date)} · {val(r.location)}</p><ExternalLink url={r.source_url}>{val(r.source_name)}</ExternalLink></>}
        {kind === "resources" && <><h3 className="font-semibold">{linkHost(r.url) ? <ExternalLink url={r.url}>{val(r.title)}</ExternalLink> : <>{val(r.title)} <ExternalLink url={r.url}>{null}</ExternalLink></>} {r.is_demo && <b className="text-red-700">DEMO</b>}</h3><p>{val(r.skill_label)} · {val(r.provider)} · {r.cost_lkr == null ? "Price not checked" : Number(r.cost_lkr) === 0 ? "Free" : lkr(r.cost_lkr)} {r.is_local && <span className="ml-2 rounded-full bg-leaf-50 px-2 py-1 text-xs">Sri Lanka</span>}</p><p className="mt-1">{val(r.note)}</p></>}
        {kind === "reports" && <><h3 className="font-semibold">{val(r.reason)}</h3><p>Listing: {val(r.listing_title)} · Tutor: {val(r.tutor_public_name)}</p>{r.message_body && <blockquote className="my-2 border-l-4 pl-3 italic">{r.message_body}</blockquote>}</>}
        {kind !== "reports" && <p className="mt-2 text-xs text-ink/55">Submitted by: {val(r.submitted_by_name ?? r.suggested_by_name)}</p>}
        <details className="mt-2 text-xs"><summary className="cursor-pointer">Technical details</summary><pre className="overflow-auto whitespace-pre-wrap">{kind === "prerequisites" ? `${r.prerequisite_skill_uri}\n${r.dependent_skill_uri}\n${r.scope}` : kind === "salaries" ? `${r.occupation_uri}\n${r.source_url}` : kind === "resources" ? `${r.skill_uri}\n${r.url}` : `Report #${r.id} · listing ${r.listing_id} · message ${r.message_id}`}</pre></details>
        {pendingAction ? <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50 p-3" role="group" aria-label="Confirm moderation decision">
          <p className="font-semibold">{pendingAction.status === "approved" ? `Approving makes this ${kind === "salaries" ? "salary" : kind === "resources" ? "learning resource" : "prerequisite"} visible to students${kind === "salaries" ? " on its career page" : ""}.` : pendingAction.status === "rejected" ? "Rejecting removes this submission from the review queue." : hiding ? "Hiding removes this listing from Peer sessions for all students." : pendingAction.outcome === "actioned" ? "Marking this handled closes the report. Nothing else changes." : "Dismissing closes this report without changing the listing."}</p>
          <label className="mt-2 block text-xs font-medium">{required ? "Reason (required)" : "Reason (optional)"}<textarea className="mt-1 w-full rounded-lg border border-ink/15 bg-white p-2" maxLength={500} value={reasons[key] ?? ""} onChange={(e) => setReasons((v) => ({ ...v, [key]: e.target.value }))} /></label>
          <div className="mt-2 flex gap-2"><button className="btn" disabled={required && !reasons[key]?.trim()} onClick={() => { setConfirm(null); queue({ ...pendingAction, reason: reasons[key]?.trim() ?? "" }); }}>Confirm</button><button className="btn-ghost" onClick={() => { setConfirm(null); setCardErr(({ [key]: _, ...rest }) => rest); }}>Cancel</button></div>
          {cardErr[key] && <p className="mt-2 text-sm text-hib-700" role="alert">{cardErr[key]}</p>}
        </div> : <div className="mt-3 flex flex-wrap gap-2">{kind === "reports" ? <><button className="btn" onClick={() => openConfirm(kind, Number(r.id), undefined, "actioned", r.listing_id ?? undefined)}>{r.listing_id ? "Hide listing" : "Mark handled"}</button><button className="btn-ghost" onClick={() => openConfirm(kind, Number(r.id), undefined, "dismissed")}>No action needed</button></> : <><button className="btn" onClick={() => openConfirm(kind, Number(r.id), "approved")}>Approve</button><button className="btn-ghost" onClick={() => openConfirm(kind, Number(r.id), "rejected")}>Reject</button></>}</div>}
      </article>})}
    </section>}
    {tab === "history" && <section className="card"><h2 className="h1 mb-3">Recent decisions</h2>{history.length ? history.map((item) => <div key={item.id} className="border-t border-ink/8 py-3 text-sm"><p><b className={`capitalize ${item.status === "withdrawn" ? "text-hib-700" : ""}`}>{item.status}</b> · {item.summary}</p><p className="text-xs text-ink/55">{item.reviewer_name}{item.created_at ? ` · ${new Date(item.created_at).toLocaleString()}` : ""}{item.reason ? ` · ${item.reason}` : ""}</p></div>) : <p className="text-sm text-ink/55">No review decisions yet.</p>}</section>}
  </div>;
}
