import { useEffect, useRef, useState } from "react";
import { api, Career, qs, Skill } from "../api";
import { ExternalLink, Icon, LoadError, PageHeader, Spinner, useToast } from "../ui";
import Review from "./Review";

type Section = "overview" | "students" | "queue" | "add" | "published" | "listings";
type Kind = "prerequisites" | "salaries" | "resources";
type Overview = {
  pending: Record<Kind | "reports", number>;
  published: Record<Kind, number>;
  listings: { active: number; hidden: number };
};
type Published = Record<string, any> & { id: number; summary: string; detail: string };
type ModeratedListing = { id: number; title: string; description: string; mode: string; area_label: string | null; skill_label: string;
  tutor_name: string; tutor_email: string; status: string; created_at: string | null; open_reports: number; hide_reason: string | null };

const SECTIONS: { id: Section; label: string; icon: "grid" | "review" | "plus" | "layers" | "peers" | "user" }[] = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "students", label: "Students", icon: "user" },
  { id: "queue", label: "Review queue", icon: "review" },
  { id: "add", label: "Add content", icon: "plus" },
  { id: "published", label: "Published", icon: "layers" },
  { id: "listings", label: "Peer listings", icon: "peers" },
];
const KIND_LABEL: Record<Kind, string> = { prerequisites: "Prerequisites", salaries: "Salary records", resources: "Learning resources" };

/** Career Guidance Unit: reviews career content, adds local evidence and moderates peer sessions. */
export default function CguPanel() {
  const [section, setSection] = useState<Section>("overview");
  return (
    <div className="space-y-5">
      <PageHeader title="CGU panel" subtitle="Follow students' career progress, review and publish career content, add local evidence, and keep peer sessions safe." />
      <div role="tablist" aria-label="CGU panel sections" className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${section === s.id ? "bg-ink text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>
            <Icon name={s.icon} className="h-4 w-4" />{s.label}
          </button>
        ))}
      </div>
      {section === "overview" && <OverviewSection onOpen={setSection} />}
      {section === "students" && <StudentsSection />}
      {section === "queue" && <Review embedded />}
      {section === "add" && <AddSection onAdded={() => setSection("queue")} />}
      {section === "published" && <PublishedSection />}
      {section === "listings" && <ListingsSection />}
    </div>
  );
}

function OverviewSection({ onOpen }: { onOpen: (s: Section) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Overview>("/cgu/overview").then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);
  if (error) return <LoadError message={error} onRetry={() => void load()} />;
  if (!data) return <div className="card flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</div>;
  const waiting = data.pending.prerequisites + data.pending.salaries + data.pending.resources + data.pending.reports;
  return (
    <div className="space-y-4">
      <section className={`card flex flex-wrap items-center justify-between gap-3 ${waiting ? "border-sun-200 bg-sun-50" : ""}`}>
        <div>
          <p className="h1">{waiting ? `${waiting} item${waiting === 1 ? "" : "s"} waiting for you` : "Nothing waiting for review"}</p>
          <p className="text-sm text-ink/60">
            {data.pending.prerequisites} prerequisites · {data.pending.salaries} salary records · {data.pending.resources} resources · {data.pending.reports} reports
          </p>
        </div>
        <button className="btn" onClick={() => onOpen("queue")}>Open review queue</button>
      </section>
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} onClick={() => onOpen("published")} className="rounded-2xl border border-ink/8 bg-white p-4 text-left hover:border-ink/20">
            <p className="text-xs font-semibold text-ink/55">Published {KIND_LABEL[k].toLowerCase()}</p>
            <p className="mt-1 font-display text-3xl font-bold">{data.published[k]}</p>
            {k === "salaries" && data.published.salaries === 0 && <p className="mt-1 text-xs text-sun-700">Students see "not enough evidence" until 3 records per level are published.</p>}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <button onClick={() => onOpen("listings")} className="rounded-2xl border border-ink/8 bg-white p-4 text-left hover:border-ink/20">
          <p className="text-xs font-semibold text-ink/55">Peer listings</p>
          <p className="mt-1 text-sm"><b className="font-display text-2xl">{data.listings.active}</b> active · <b>{data.listings.hidden}</b> hidden by CGU</p>
        </button>
        <button onClick={() => onOpen("add")} className="rounded-2xl border border-dashed border-brand-300 bg-brand-50 p-4 text-left text-brand-800 hover:border-brand-500">
          <p className="flex items-center gap-2 font-semibold"><Icon name="plus" className="h-4 w-4" /> Add local evidence</p>
          <p className="mt-1 text-sm">Salary records from Sri Lankan job ads, learning resources and learn-before prerequisites. A second CGU member approves each one.</p>
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ add */

function SkillField({ label, value, onChange }: { label: string; value: Skill | null; onChange: (s: Skill | null) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Skill[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(() => {
      api<Skill[]>(`/skills/search?q=${encodeURIComponent(term)}`).then((r) => { if (mine === seq.current) setHits(r.slice(0, 8)); }).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  if (value) return (
    <div className="text-sm font-medium">{label}
      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5">
        <span>{value.label}</span>
        <button type="button" className="text-xs font-semibold text-brand-700 underline" onClick={() => { onChange(null); setQ(""); }}>Change</button>
      </div>
    </div>
  );
  return (
    <label className="relative block text-sm font-medium">{label}
      <input className="input mt-1" placeholder="Search ESCO skills, e.g. SQL" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-ink/10 bg-white p-1 shadow-lg">
          {hits.map((s) => <li key={s.uri}><button type="button" className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-paper" onClick={() => { onChange(s); setHits([]); }}>{s.label}</button></li>)}
        </ul>
      )}
    </label>
  );
}

function useCareers() {
  const [careers, setCareers] = useState<Career[]>([]);
  useEffect(() => { api<Career[]>("/careers").then(setCareers).catch(() => {}); }, []);
  return careers;
}

function AddSection({ onAdded }: { onAdded: () => void }) {
  const [kind, setKind] = useState<Kind>("salaries");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === k ? "bg-brand-600 text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>{KIND_LABEL[k]}</button>
        ))}
      </div>
      <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-800">
        Everything you add goes to the review queue. Another CGU member must approve it before students see it.
      </p>
      {kind === "salaries" && <SalaryForm onAdded={onAdded} />}
      {kind === "resources" && <ResourceForm onAdded={onAdded} />}
      {kind === "prerequisites" && <PrerequisiteForm onAdded={onAdded} />}
    </div>
  );
}

function useSubmit(onAdded: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (path: string, body: unknown, reset: () => void) => {
    setBusy(true); setError("");
    try {
      await api(path, { method: "POST", json: body });
      toast("Added to the review queue");
      reset();
      onAdded();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return { busy, error, submit };
}

const today = () => new Date().toISOString().slice(0, 10);
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));

function SalaryForm({ onAdded }: { onAdded: () => void }) {
  const careers = useCareers();
  const blank = { occupation_uri: "", job_title: "", experience_level: "entry", min: "", max: "", period: "month", gross_or_net: "gross",
    observation_date: today(), location: "Colombo", source_name: "", source_url: "", method: "job_ad" };
  const [f, setF] = useState(blank);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const { busy, error, submit } = useSubmit(onAdded);
  const min = num(f.min), max = num(f.max);
  const rangeBad = min !== null && max !== null && min > max;
  const ready = f.occupation_uri && f.job_title.trim() && (min !== null || max !== null) && !rangeBad && f.source_name.trim() && f.source_url.trim();
  return (
    <form className="card grid gap-4 md:grid-cols-2" onSubmit={(e) => {
      e.preventDefault();
      void submit("/cgu/salaries", { occupation_uri: f.occupation_uri, job_title: f.job_title.trim(), experience_level: f.experience_level,
        min_lkr: min, max_lkr: max, period: f.period, gross_or_net: f.gross_or_net, observation_date: f.observation_date,
        location: f.location.trim() || null, source_name: f.source_name.trim(), source_url: f.source_url.trim(), method: f.method }, () => setF(blank));
    }}>
      <label className="text-sm font-medium">Career<select className="input mt-1" required value={f.occupation_uri} onChange={set("occupation_uri")}>
        <option value="">Choose a career…</option>{careers.map((c) => <option key={c.uri} value={c.uri}>{c.display_name}</option>)}</select></label>
      <label className="text-sm font-medium">Job title as advertised<input className="input mt-1" required maxLength={200} placeholder="Associate Software Engineer" value={f.job_title} onChange={set("job_title")} /></label>
      <label className="text-sm font-medium">Experience level<select className="input mt-1" value={f.experience_level} onChange={set("experience_level")}>
        <option value="entry">Entry</option><option value="mid">Mid</option><option value="senior">Senior</option></select></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-medium">Min (LKR)<input className="input mt-1" inputMode="numeric" placeholder="120000" value={f.min} onChange={set("min")} /></label>
        <label className="text-sm font-medium">Max (LKR)<input className="input mt-1" inputMode="numeric" placeholder="180000" value={f.max} onChange={set("max")} /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-medium">Per<select className="input mt-1" value={f.period} onChange={set("period")}><option value="month">Month</option><option value="year">Year</option></select></label>
        <label className="text-sm font-medium">Gross / net<select className="input mt-1" value={f.gross_or_net} onChange={set("gross_or_net")}><option value="gross">Gross</option><option value="net">Net</option></select></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-medium">Observed on<input type="date" className="input mt-1" max={today()} value={f.observation_date} onChange={set("observation_date")} /></label>
        <label className="text-sm font-medium">Location<input className="input mt-1" maxLength={100} value={f.location} onChange={set("location")} /></label>
      </div>
      <label className="text-sm font-medium">Source name<input className="input mt-1" required maxLength={200} placeholder="topjobs.lk advert" value={f.source_name} onChange={set("source_name")} /></label>
      <label className="text-sm font-medium">Source link<input type="url" className="input mt-1" required maxLength={500} placeholder="https://…" value={f.source_url} onChange={set("source_url")} /></label>
      <label className="text-sm font-medium">Method<select className="input mt-1" value={f.method} onChange={set("method")}>
        <option value="job_ad">Job advert</option><option value="official_statistic">Official statistic</option><option value="survey">Survey</option><option value="other">Other</option></select></label>
      <div className="flex flex-col justify-end gap-2">
        {rangeBad && <p className="text-sm text-hib-700">The minimum is higher than the maximum.</p>}
        {error && <p role="alert" className="text-sm text-hib-700">{error}</p>}
        <button className="btn" disabled={busy || !ready}>{busy && <Spinner />} Send for review</button>
      </div>
    </form>
  );
}

function ResourceForm({ onAdded }: { onAdded: () => void }) {
  const [skill, setSkill] = useState<Skill | null>(null);
  const blank = { title: "", provider: "", url: "", cost: "", is_local: false };
  const [f, setF] = useState(blank);
  const { busy, error, submit } = useSubmit(onAdded);
  const ready = skill && f.title.trim() && f.provider.trim() && f.url.trim();
  return (
    <form className="card grid gap-4 md:grid-cols-2" onSubmit={(e) => {
      e.preventDefault();
      if (!skill) return;
      void submit("/cgu/resources", { title: f.title.trim(), provider: f.provider.trim(), url: f.url.trim(), skill_uri: skill.uri,
        is_local: f.is_local, cost_lkr: num(f.cost), page_checked: today() }, () => { setF(blank); setSkill(null); });
    }}>
      <SkillField label="Skill it teaches" value={skill} onChange={setSkill} />
      <label className="text-sm font-medium">Title<input className="input mt-1" required maxLength={300} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <label className="text-sm font-medium">Provider<input className="input mt-1" required maxLength={200} placeholder="University of Moratuwa, freeCodeCamp…" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} /></label>
      <label className="text-sm font-medium">Link<input type="url" className="input mt-1" required maxLength={500} placeholder="https://…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
      <label className="text-sm font-medium">Cost in LKR (0 = free, blank = not checked)<input className="input mt-1" inputMode="numeric" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></label>
      <label className="flex items-center gap-2 self-end text-sm font-medium"><input type="checkbox" checked={f.is_local} onChange={(e) => setF({ ...f, is_local: e.target.checked })} /> Offered in Sri Lanka</label>
      <div className="md:col-span-2">
        {error && <p role="alert" className="mb-2 text-sm text-hib-700">{error}</p>}
        <button className="btn" disabled={busy || !ready}>{busy && <Spinner />} Send for review</button>
      </div>
    </form>
  );
}

function PrerequisiteForm({ onAdded }: { onAdded: () => void }) {
  const careers = useCareers();
  const [first, setFirst] = useState<Skill | null>(null);
  const [then, setThen] = useState<Skill | null>(null);
  const blank = { scope: "global", evidence_url: "", evidence_location: "", rationale: "" };
  const [f, setF] = useState(blank);
  const { busy, error, submit } = useSubmit(onAdded);
  const same = first && then && first.uri === then.uri;
  const ready = first && then && !same && f.evidence_url.trim() && f.evidence_location.trim() && f.rationale.trim();
  return (
    <form className="card grid gap-4 md:grid-cols-2" onSubmit={(e) => {
      e.preventDefault();
      if (!first || !then) return;
      void submit("/cgu/prerequisites", { prerequisite_skill_uri: first.uri, dependent_skill_uri: then.uri, scope: f.scope,
        evidence_url: f.evidence_url.trim(), evidence_location: f.evidence_location.trim(), rationale: f.rationale.trim() },
        () => { setF(blank); setFirst(null); setThen(null); });
    }}>
      <SkillField label="Learn this first" value={first} onChange={setFirst} />
      <SkillField label="…before this" value={then} onChange={setThen} />
      <label className="text-sm font-medium">Applies to<select className="input mt-1" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
        <option value="global">All careers</option>{careers.map((c) => <option key={c.uri} value={c.uri}>{c.display_name} only</option>)}</select></label>
      <label className="text-sm font-medium">Evidence link<input type="url" className="input mt-1" required maxLength={500} placeholder="Course syllabus, curriculum…" value={f.evidence_url} onChange={(e) => setF({ ...f, evidence_url: e.target.value })} /></label>
      <label className="text-sm font-medium">Where in the evidence<input className="input mt-1" required maxLength={200} placeholder="Module 2, page 4" value={f.evidence_location} onChange={(e) => setF({ ...f, evidence_location: e.target.value })} /></label>
      <label className="text-sm font-medium md:col-span-2">Why<textarea className="input mt-1" required maxLength={4000} rows={3} value={f.rationale} onChange={(e) => setF({ ...f, rationale: e.target.value })} /></label>
      <div className="md:col-span-2">
        {same && <p className="mb-2 text-sm text-hib-700">Pick two different skills.</p>}
        {error && <p role="alert" className="mb-2 text-sm text-hib-700">{error}</p>}
        <button className="btn" disabled={busy || !ready}>{busy && <Spinner />} Send for review</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------ published */

function PublishedSection() {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>("resources");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Published[] | null>(null);
  const [error, setError] = useState("");
  const [withdrawing, setWithdrawing] = useState<Published | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    setRows(null);
    return api<Published[]>(`/cgu/content/${kind}${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
      .then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
  };
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [kind, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const withdraw = async () => {
    if (!withdrawing) return;
    setBusy(true);
    try {
      await api(`/cgu/${kind}/${withdrawing.id}/withdraw`, { method: "POST", json: { reason: reason.trim() } });
      toast("Withdrawn. Students no longer see it.");
      setWithdrawing(null); setReason(""); await load();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  };
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-full px-4 py-2 text-sm font-semibold ${kind === k ? "bg-brand-600 text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        <input aria-label="Search published content" className="input ml-auto w-full max-w-xs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="text-xs text-ink/55">What students can see now. Withdraw anything outdated, wrong or with a dead link; it stays on record as withdrawn.</p>
      {error ? <LoadError message={error} onRetry={() => void load()} /> : !rows ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p>
        : rows.length === 0 ? <p className="py-4 text-sm text-ink/55">Nothing published{q ? " matches" : " yet"}.</p> : (
        <ul className="divide-y divide-ink/8">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.summary} {r.is_demo && <b className="text-red-700">DEMO</b>}</p>
                <p className="text-xs text-ink/55">{r.detail}{r.reviewed_at ? ` · approved ${new Date(r.reviewed_at).toLocaleDateString()}` : ""}</p>
                {kind === "salaries" && <p className="text-xs">Rs. {r.min_lkr?.toLocaleString("en-LK") ?? "—"} – {r.max_lkr?.toLocaleString("en-LK") ?? "—"} / {r.period}</p>}
                {(r.url || r.source_url || r.evidence_url) && <ExternalLink url={r.url ?? r.source_url ?? r.evidence_url} className="text-xs text-brand-600 underline">Open source</ExternalLink>}
              </div>
              <button className="btn-ghost text-hib-700" onClick={() => { setWithdrawing(r); setReason(""); }}>Withdraw</button>
            </li>
          ))}
        </ul>
      )}
      {withdrawing && (
        <div role="dialog" aria-modal="true" aria-label="Withdraw published content" className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <form className="card w-full max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); void withdraw(); }}>
            <h2 className="h1">Withdraw from students?</h2>
            <p className="text-sm"><b>{withdrawing.summary}</b> will disappear from career pages and roadmaps.</p>
            <label className="block text-sm font-medium">Reason (kept in the review history)
              <textarea className="input mt-1" required minLength={3} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="flex gap-2">
              <button className="btn bg-hib-700" disabled={busy || reason.trim().length < 3}>{busy && <Spinner />} Withdraw</button>
              <button type="button" className="btn-ghost" onClick={() => setWithdrawing(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------- listings */

function ListingsSection() {
  const toast = useToast();
  const [status, setStatus] = useState<"hidden" | "active">("hidden");
  const [rows, setRows] = useState<ModeratedListing[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [hideReason, setHideReason] = useState<{ id: number; reason: string } | null>(null);
  const load = () => {
    setRows(null);
    return api<ModeratedListing[]>(`/cgu/listings?status=${status}`).then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
  };
  useEffect(() => { void load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (id: number, path: string, body: unknown, done: string) => {
    setBusy(id);
    try { await api(path, { method: "POST", json: body }); toast(done); setHideReason(null); await load(); }
    catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(null); }
  };
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setStatus("hidden")} className={`rounded-full px-4 py-2 text-sm font-semibold ${status === "hidden" ? "bg-brand-600 text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>Hidden by CGU</button>
        <button onClick={() => setStatus("active")} className={`rounded-full px-4 py-2 text-sm font-semibold ${status === "active" ? "bg-brand-600 text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>Active</button>
      </div>
      <p className="text-xs text-ink/55">
        {status === "hidden" ? "Restoring a listing closes it instead of publishing it; the tutor reopens it when ready." : "Hide a listing that breaks the rules, even without a report."}
      </p>
      {error ? <LoadError message={error} onRetry={() => void load()} /> : !rows ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p>
        : rows.length === 0 ? <p className="py-4 text-sm text-ink/55">No {status} listings.</p> : (
        <ul className="divide-y divide-ink/8">
          {rows.map((l) => (
            <li key={l.id} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{l.title} {l.open_reports > 0 && <span className="ml-1 rounded-full bg-hib-50 px-2 py-0.5 text-xs text-hib-700">{l.open_reports} open report{l.open_reports === 1 ? "" : "s"}</span>}</p>
                  <p className="text-xs text-ink/55">{l.skill_label} · {l.mode.replace("_", " ")}{l.area_label ? ` · ${l.area_label}` : ""} · {l.tutor_name} ({l.tutor_email})</p>
                  <p className="mt-1 line-clamp-2 text-ink/70">{l.description}</p>
                  {l.hide_reason && <p className="mt-1 text-xs">Hidden because: {l.hide_reason}</p>}
                </div>
                {status === "hidden"
                  ? <button className="btn-ghost" disabled={busy === l.id} onClick={() => void act(l.id, `/cgu/listings/${l.id}/unhide`, undefined, "Restored as closed")}>{busy === l.id && <Spinner />} Restore</button>
                  : <button className="btn-ghost text-hib-700" onClick={() => setHideReason({ id: l.id, reason: "" })}>Hide</button>}
              </div>
              {hideReason?.id === l.id && (
                <form className="flex flex-wrap gap-2 rounded-xl bg-hib-50 p-3" onSubmit={(e) => { e.preventDefault(); void act(l.id, `/cgu/listings/${l.id}/hide`, { reason: hideReason.reason.trim() }, "Listing hidden"); }}>
                  <input aria-label="Reason for hiding" className="input min-w-[14rem] flex-1" required maxLength={500} placeholder="Reason (kept on record)" value={hideReason.reason} onChange={(e) => setHideReason({ id: l.id, reason: e.target.value })} />
                  <button className="btn" disabled={busy === l.id || !hideReason.reason.trim()}>Hide listing</button>
                  <button type="button" className="btn-ghost" onClick={() => setHideReason(null)}>Cancel</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------- students */

type StudentRow = { id: number; name: string; email: string; department: string | null; goal: string | null; coverage: number | null;
  skills: number; evidence_sources: string[]; milestones_done: number; joined: string | null };
type StudentDetail = { id: number; name: string; email: string; department: string | null; interests: string | null; joined: string | null;
  goal: { name: string; coverage: number; have: number; missing: string[] } | null;
  milestones: Record<"not_started" | "in_progress" | "completed", number>;
  skills: { label: string; sources: string[] }[]; best_matches: { name: string; coverage: number }[] };

const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);

function StudentsSection() {
  const [q, setQ] = useState("");
  const [department, setDepartment] = useState("");
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [rows, setRows] = useState<StudentRow[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { api<{ id: number; name: string }[]>("/profile/departments").then(setDepartments).catch(() => {}); }, []);
  const load = () => {
    setRows(null);
    return api<StudentRow[]>(`/cgu/students${qs({ q: q.trim(), department })}`).then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
  };
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [q, department]); // eslint-disable-line react-hooks/exhaustive-deps
  const withGoal = rows?.filter((r) => r.goal).length ?? 0;
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <input aria-label="Search students" className="input w-full max-w-xs" placeholder="Search by name or e-mail…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Department" className="input w-auto" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
        </select>
        {rows && <p className="ml-auto text-xs text-ink/55">{rows.length} student{rows.length === 1 ? "" : "s"} · {withGoal} with a career goal</p>}
      </div>
      <p className="text-xs text-ink/55">Career progress only, for guidance conversations. Messages, home area and imported documents are not shown here.</p>
      {error ? <LoadError message={error} onRetry={() => void load()} /> : !rows ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p>
        : rows.length === 0 ? <p className="py-4 text-sm text-ink/55">No students{q || department ? " match" : " yet"}.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink/55">
              <tr><th className="py-2 pr-3">Student</th><th className="pr-3">Department</th><th className="pr-3">Career goal</th>
                <th className="pr-3">Essential skills</th><th className="pr-3">Confirmed skills</th><th className="pr-3">Roadmap steps done</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-ink/8">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-2.5 pr-3"><p className="font-semibold">{r.name}</p><p className="text-xs text-ink/55">{r.email}</p></td>
                  <td className="pr-3">{r.department ?? <span className="text-ink/45">Not set</span>}</td>
                  <td className="pr-3">{r.goal ?? <span className="text-ink/45">Not chosen</span>}</td>
                  <td className="pr-3">{r.goal ? <span className="font-semibold">{pct(r.coverage)}</span> : "—"}</td>
                  <td className="pr-3">{r.skills}{r.evidence_sources.length > 0 && <span className="block text-xs text-ink/55">from {r.evidence_sources.join(", ")}</span>}</td>
                  <td className="pr-3">{r.milestones_done}</td>
                  <td><button className="btn-ghost" onClick={() => setOpen(r.id)}>View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open !== null && <StudentDialog id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function StudentDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const [d, setD] = useState<StudentDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<StudentDetail>(`/cgu/students/${id}`).then(setD).catch((e) => setError(e.message)); }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Student progress" className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div className="card max-h-[85vh] w-full max-w-2xl space-y-4 overflow-auto" onClick={(e) => e.stopPropagation()}>
        {error ? <p className="text-sm text-hib-700">{error}</p> : !d ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p> : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="h1">{d.name}</h2>
                <p className="text-sm text-ink/60">{d.email} · {d.department ?? "Department not set"}{d.interests ? ` · interests ${d.interests}` : ""}</p>
              </div>
              <button className="btn-ghost" onClick={onClose} aria-label="Close"><Icon name="x" className="h-4 w-4" /></button>
            </div>
            {d.goal ? (
              <div className="rounded-xl bg-paper p-3 text-sm">
                <p><b>Goal: {d.goal.name}</b> — {pct(d.goal.coverage)} of essential skills ({d.goal.have} of {d.goal.have + d.goal.missing.length})</p>
                <p className="mt-1 text-xs text-ink/60">Roadmap: {d.milestones.completed} done · {d.milestones.in_progress} in progress · {d.milestones.not_started} not started</p>
                {d.goal.missing.length > 0 && <p className="mt-2 text-xs"><b>Still missing:</b> {d.goal.missing.slice(0, 25).join(", ")}{d.goal.missing.length > 25 ? ` and ${d.goal.missing.length - 25} more` : ""}</p>}
              </div>
            ) : <p className="rounded-xl bg-paper p-3 text-sm">No career goal chosen yet.</p>}
            {d.best_matches.length > 0 && (
              <p className="text-sm"><b>Closest careers by current skills:</b> {d.best_matches.map((m) => `${m.name} (${pct(m.coverage)})`).join(" · ")}</p>
            )}
            <div>
              <p className="text-sm font-semibold">Confirmed skills ({d.skills.length})</p>
              {d.skills.length === 0 ? <p className="text-sm text-ink/55">None yet.</p> : (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {d.skills.map((s) => (
                    <li key={s.label} className="rounded-full bg-white px-2.5 py-1 text-xs ring-1 ring-ink/10" title={`Source: ${s.sources.join(", ")}`}>
                      {s.label}{s.sources.some((x) => x !== "manual") && <span className="ml-1 text-brand-700">✓ evidence</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
