import { ReactNode, useEffect, useRef, useState } from "react";
import { api, getToken, qs, Skill } from "../api";
import { Icon, LoadError, PageHeader, Spinner, useToast } from "../ui";

type Section = "overview" | "samples" | "evaluation";
type Status = "new" | "annotated" | "reviewed" | "excluded";
type Overview = { collection_enabled: boolean; info_sheet_set: boolean; consent_version: string; consenting_students: number;
  participants: number; participant_splits: Record<"train" | "validation" | "test", number>;
  by_source: Record<string, Record<Status, number>>; samples: number };
type Row = { id: number; participant: string; split: string; source_type: string; ref: string; length: number; preview: string;
  predictions: number; gold: number | null; status: Status; created_at: string | null };
type Prediction = { start: number; end: number; text: string; uris: string[]; confidence: number; method: string };
type Span = { start: number; end: number; text?: string; uri: string | null };
type Sample = { id: number; participant: string; split: string; source_type: string; ref: string; text: string; predictions: Prediction[];
  method: string; annotation: Span[] | null; status: Status; note: string | null; consent_reference: string; labels: Record<string, string>;
  annotator: string | null; reviewer: string | null; annotated_at: string | null; reviewed_at: string | null };
type Prf = { precision: number; recall: number; f1: number; tp: number; fp: number; fn: number };
type Evaluation = { documents: Record<string, number>; statuses: string[]; split: string; note: string;
  results: Record<string, { span_exact: Prf; span_overlap: Prf; skill_set: Prf }> };

const SOURCES = ["github", "linkedin", "certificate"];
const STATUS_STYLE: Record<Status, string> = {
  new: "bg-sky-50 text-sky-800", annotated: "bg-sun-50 text-sun-800", reviewed: "bg-leaf-50 text-leaf-800", excluded: "bg-ink/5 text-ink/60",
};
const tab = (on: boolean) => `rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-brand-600 text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`;

/** Objective 1 research data: consented, pseudonymous samples; annotation; evaluation; export for training. */
export default function Research() {
  const [section, setSection] = useState<Section>("overview");
  const [openId, setOpenId] = useState<number | null>(null);
  return (
    <div className="space-y-5">
      <PageHeader title="Research data" subtitle="Consented student samples under code numbers: annotate skills, check the model, export gold data for training." />
      <div role="tablist" aria-label="Research sections" className="flex flex-wrap gap-2">
        {([["overview", "Overview", "grid"], ["samples", "Samples", "database"], ["evaluation", "Evaluation", "trophy"]] as const).map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={section === id} onClick={() => { setSection(id); setOpenId(null); }}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${section === id ? "bg-ink text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>
            <Icon name={icon} className="h-4 w-4" />{label}
          </button>
        ))}
      </div>
      {section === "overview" && <OverviewSection onOpen={() => setSection("samples")} />}
      {section === "samples" && (openId === null ? <SamplesSection onOpen={setOpenId} /> : <Annotator id={openId} onBack={() => setOpenId(null)} onNext={setOpenId} />)}
      {section === "evaluation" && <EvaluationSection />}
    </div>
  );
}

async function downloadExport(includeAnnotated: boolean) {
  const res = await fetch(`/api/research/export.csv${includeAnnotated ? "?include_annotated=true" : ""}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "student_annotations.csv";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function OverviewSection({ onOpen }: { onOpen: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Overview>("/research/overview").then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);
  if (error) return <LoadError message={error} onRetry={() => void load()} />;
  if (!data) return <div className="card flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</div>;
  const total = (st: Status) => Object.values(data.by_source).reduce((n, r) => n + (r[st] ?? 0), 0);
  return (
    <div className="space-y-4">
      <section className={`card text-sm ${data.collection_enabled ? "border-leaf-200 bg-leaf-50" : "border-sun-200 bg-sun-50"}`}>
        <p className="font-semibold">{data.collection_enabled ? "Collection is ON" : "Collection is OFF"}</p>
        <p className="mt-1 text-ink/70">
          {data.collection_enabled
            ? `New imports by students with current consent (information sheet ${data.consent_version}) are stored here, with their name, e-mail and GitHub username removed.`
            : "Nothing is being stored. The IT admin turns it on with RESEARCH_COLLECTION=true once ethics approval is given."}
          {!data.info_sheet_set && " The information sheet link (RESEARCH_INFO_URL) isn't set, so students can't give consent yet."}
        </p>
      </section>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Students consenting" value={data.consenting_students} />
        <Stat label="Participants with samples" value={data.participants}
          hint={`train ${data.participant_splits.train} · val ${data.participant_splits.validation} · test ${data.participant_splits.test}`} />
        <Stat label="Waiting for annotation" value={total("new")} />
        <Stat label="Reviewed (gold)" value={total("reviewed")} hint={`${total("annotated")} waiting for a second check`} />
      </div>
      <section className="card space-y-3">
        <h2 className="h2">Samples by source</h2>
        {data.samples === 0 ? <p className="text-sm text-ink/55">No samples yet.</p> : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink/55"><tr><th className="py-1.5">Source</th><th>New</th><th>Annotated</th><th>Reviewed</th><th>Excluded</th></tr></thead>
            <tbody className="divide-y divide-ink/8">
              {Object.entries(data.by_source).map(([src, r]) => (
                <tr key={src}><td className="py-1.5 capitalize">{src}</td><td>{r.new}</td><td>{r.annotated}</td><td>{r.reviewed}</td><td>{r.excluded}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={onOpen}>Open samples</button>
          <button className="btn-ghost" onClick={() => downloadExport(false).catch((e) => toast((e as Error).message, "error"))}>
            <Icon name="download" className="h-4 w-4" /> Export reviewed (CSV)
          </button>
        </div>
        <p className="text-xs text-ink/55">
          The CSV matches data/curated/student_annotations_to_collect.csv: run <code>python ml/convert_annotations.py --input &lt;file&gt;</code>, then the training scripts.
          Splits are by participant, so one student's writing is never in both training and test. Exported files leave this system: store them securely and delete them when a participant withdraws.
        </p>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4">
      <p className="text-xs font-semibold text-ink/55">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink/55">{hint}</p>}
    </div>
  );
}

function SamplesSection({ onOpen }: { onOpen: (id: number) => void }) {
  const [source, setSource] = useState("");
  const [status, setStatus] = useState<Status | "">("new");
  const [participant, setParticipant] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setRows(null);
    return api<Row[]>(`/research/samples${qs({ source, status, participant: participant.trim() })}`)
      .then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
  };
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [source, status, participant]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <select aria-label="Source" className="input w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>{SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <div className="flex flex-wrap gap-2">
          {(["new", "annotated", "reviewed", "excluded", ""] as const).map((s) => (
            <button key={s || "all"} onClick={() => setStatus(s)} className={tab(status === s)}>{s || "all"}</button>
          ))}
        </div>
        <input aria-label="Participant code" className="input w-32" placeholder="e.g. P004" value={participant} onChange={(e) => setParticipant(e.target.value)} />
      </div>
      {error ? <LoadError message={error} onRetry={() => void load()} /> : !rows ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p>
        : rows.length === 0 ? <p className="py-4 text-sm text-ink/55">No samples here.</p> : (
        <ul className="divide-y divide-ink/8">
          {rows.map((r) => (
            <li key={r.id}>
              <button className="w-full py-3 text-left text-sm hover:bg-paper" onClick={() => onOpen(r.id)}>
                <p className="flex flex-wrap items-center gap-2">
                  <b>S{String(r.id).padStart(5, "0")}</b>
                  <span className="text-ink/60">{r.participant} · {r.split} · {r.source_type} · {r.ref}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                  <span className="ml-auto text-xs text-ink/55">{r.predictions} predicted{r.gold !== null ? ` · ${r.gold} gold` : ""} · {r.length} chars</span>
                </p>
                <p className="mt-1 line-clamp-2 text-ink/70">{r.preview}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------------------------------------- annotator */

function SkillPicker({ onPick }: { onPick: (s: Skill | null) => void }) {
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
  return (
    <div className="relative flex flex-wrap gap-2">
      <input autoFocus aria-label="ESCO skill" className="input min-w-[14rem] flex-1" placeholder="Search ESCO skills…" value={q} onChange={(e) => setQ(e.target.value)} />
      <button type="button" className="btn-ghost" onClick={() => onPick(null)} title="A real skill with no ESCO concept">Unmapped skill</button>
      {hits.length > 0 && (
        <ul className="absolute top-full z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-ink/10 bg-white p-1 shadow-lg">
          {hits.map((s) => <li key={s.uri}><button type="button" className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-paper" onClick={() => onPick(s)}>{s.label}</button></li>)}
        </ul>
      )}
    </div>
  );
}

/** Text with the spans highlighted. Overlapping spans are shown by their earliest start. */
function Highlighted({ text, spans, tone }: { text: string; spans: { start: number; end: number }[]; tone: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  [...spans].sort((a, b) => a.start - b.start).forEach((s, i) => {
    if (s.start < at) return;
    parts.push(<span key={`t${i}`}>{text.slice(at, s.start)}</span>);
    parts.push(<mark key={`m${i}`} className={`rounded px-0.5 ${tone}`}>{text.slice(s.start, s.end)}</mark>);
    at = s.end;
  });
  parts.push(<span key="end">{text.slice(at)}</span>);
  return <>{parts}</>;
}

function Annotator({ id, onBack, onNext }: { id: number; onBack: () => void; onNext: (id: number) => void }) {
  const toast = useToast();
  const [s, setS] = useState<Sample | null>(null);
  const [error, setError] = useState("");
  const [spans, setSpans] = useState<Span[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<{ start: number; end: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLPreElement>(null);

  const load = () => api<Sample>(`/research/samples/${id}`).then((d) => {
    setS(d); setError(""); setSpans(d.annotation ?? []); setLabels(d.labels); setNote(d.note ?? ""); setPending(null);
  }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <LoadError message={error} onRetry={() => void load()} />;
  if (!s) return <div className="card flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</div>;

  /** Character offsets of the current selection inside the sample text, trimmed of spaces. */
  const takeSelection = () => {
    const sel = window.getSelection();
    const el = textRef.current;
    if (!sel || sel.rangeCount === 0 || !el || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    let start = pre.toString().length;
    let end = start + range.toString().length;
    while (start < end && /\s/.test(s.text[start])) start++;
    while (end > start && /\s/.test(s.text[end - 1])) end--;
    if (end > start) setPending({ start, end });
  };

  const addSpan = (skill: Skill | null) => {
    if (!pending) return;
    if (skill) setLabels((l) => ({ ...l, [skill.uri]: skill.label }));
    setSpans((x) => [...x.filter((y) => !(y.start === pending.start && y.end === pending.end)), { ...pending, text: s.text.slice(pending.start, pending.end), uri: skill?.uri ?? null }]
      .sort((a, b) => a.start - b.start));
    setPending(null);
    window.getSelection()?.removeAllRanges();
  };
  const acceptPredictions = () => {
    const have = new Set(spans.map((x) => `${x.start}:${x.end}`));
    const add = s.predictions.filter((p) => !have.has(`${p.start}:${p.end}`))
      .map((p) => ({ start: p.start, end: p.end, text: p.text, uri: p.uris.length === 1 ? p.uris[0] : null }));
    setSpans([...spans, ...add].sort((a, b) => a.start - b.start));
    toast(add.length ? `${add.length} prediction${add.length === 1 ? "" : "s"} added. Check each one: ambiguous ones are set to unmapped.` : "Every prediction is already in the annotation.");
  };
  const save = async (status: "annotated" | "excluded") => {
    setBusy(true);
    try {
      await api(`/research/samples/${s.id}/annotation`, { method: "PUT", json: { spans: spans.map(({ start, end, uri }) => ({ start, end, uri })), status, note: note.trim() || null } });
      toast(status === "excluded" ? "Excluded from the dataset" : "Saved. A second researcher should review it.");
      await load();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  };
  const post = async (path: "review" | "reopen") => {
    setBusy(true);
    try {
      const r = await api<{ self_reviewed?: boolean }>(`/research/samples/${s.id}/${path}`, { method: "POST" });
      toast(path === "review" ? (r.self_reviewed ? "Marked reviewed. Note: you also annotated it, so it isn't an independent check." : "Reviewed: it is now gold data.") : "Reopened");
      await load();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  };
  const nextNew = async () => {
    const rows = await api<Row[]>(`/research/samples${qs({ status: "new", limit: 50 })}`).catch(() => []);
    const next = rows.find((r) => r.id !== s.id);
    if (next) onNext(next.id); else { toast("No more new samples."); onBack(); }
  };
  const dirty = JSON.stringify(spans.map(({ start, end, uri }) => [start, end, uri])) !== JSON.stringify((s.annotation ?? []).map(({ start, end, uri }) => [start, end, uri])) || (note.trim() || null) !== (s.note ?? null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" onClick={onBack}>← All samples</button>
        <b>S{String(s.id).padStart(5, "0")}</b>
        <span className="text-sm text-ink/60">{s.participant} · {s.split} · {s.source_type} · {s.ref} · consent {s.consent_reference}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[s.status]}`}>{s.status}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <section className="card space-y-3">
          <p className="text-xs text-ink/55">Select a skill mention in the text with the mouse, then choose its ESCO skill. Mark only skills the student shows they have.</p>
          <pre ref={textRef} onMouseUp={takeSelection} className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-paper p-3 font-sans text-sm leading-relaxed">
            <Highlighted text={s.text} spans={spans} tone="bg-leaf-100" />
          </pre>
          {pending && (
            <div className="space-y-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm">
              <p>Label <b>“{s.text.slice(pending.start, pending.end)}”</b> as:</p>
              <SkillPicker onPick={addSpan} />
              <button className="text-xs underline" onClick={() => setPending(null)}>Cancel</button>
            </div>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Model predictions ({s.predictions.length}, {s.method})</summary>
            <div className="mt-2 space-y-2">
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-paper p-3 font-sans text-xs"><Highlighted text={s.text} spans={s.predictions} tone="bg-sky-100" /></pre>
              <ul className="space-y-1 text-xs">
                {s.predictions.map((p, i) => (
                  <li key={i}>“{p.text}” → {p.uris.map((u) => labels[u] ?? u).join(" / ")} <span className="text-ink/50">({Math.round(p.confidence * 100)}%, {p.method})</span></li>
                ))}
              </ul>
            </div>
          </details>
        </section>
        <aside className="card space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <h2 className="h2">Gold annotation ({spans.length})</h2>
            {s.predictions.length > 0 && <button className="text-xs font-semibold text-brand-700 underline" onClick={acceptPredictions}>Add model predictions</button>}
          </div>
          {spans.length === 0 ? <p className="text-ink/55">No skills marked. Saving with none makes it a negative example.</p> : (
            <ul className="space-y-1.5">
              {spans.map((x) => (
                <li key={`${x.start}:${x.end}`} className="flex items-start justify-between gap-2 rounded-lg bg-paper px-2.5 py-1.5">
                  <span>“{s.text.slice(x.start, x.end)}” → {x.uri ? labels[x.uri] ?? x.uri : <i>unmapped</i>}</span>
                  <button aria-label="Remove" className="text-ink/45 hover:text-hib-700" onClick={() => setSpans(spans.filter((y) => y !== x))}><Icon name="x" className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <label className="block text-xs font-medium">Note (optional)
            <textarea className="input mt-1" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn" disabled={busy} onClick={() => void save("annotated")}>{busy && <Spinner />} Save annotation</button>
            <button className="btn-ghost" disabled={busy} onClick={() => void save("excluded")} title="Not usable: wrong language, not the student's own text, empty…">Exclude</button>
          </div>
          {s.status === "annotated" && !dirty && <button className="btn w-full bg-leaf-700" disabled={busy} onClick={() => void post("review")}>Approve as reviewed</button>}
          {(s.status === "reviewed" || s.status === "excluded") && <button className="btn-ghost w-full" disabled={busy} onClick={() => void post("reopen")}>Reopen</button>}
          {dirty && <p className="text-xs text-sun-700">Unsaved changes.</p>}
          <p className="text-xs text-ink/55">
            {s.annotator ? `Annotated by ${s.annotator}${s.annotated_at ? ` on ${new Date(s.annotated_at).toLocaleDateString()}` : ""}.` : "Not annotated yet."}
            {s.reviewer ? ` Reviewed by ${s.reviewer}.` : ""}
          </p>
          <button className="btn-ghost w-full" onClick={() => void nextNew()}>Next new sample →</button>
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- evaluation */

function EvaluationSection() {
  const toast = useToast();
  const [includeAnnotated, setIncludeAnnotated] = useState(false);
  const [split, setSplit] = useState("");
  const [data, setData] = useState<Evaluation | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setData(null);
    return api<Evaluation>(`/research/evaluation${qs({ include_annotated: includeAnnotated || undefined, split })}`)
      .then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message));
  };
  useEffect(() => { void load(); }, [includeAnnotated, split]); // eslint-disable-line react-hooks/exhaustive-deps
  const f = (v: number) => v.toFixed(3);
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          {(["", "train", "validation", "test"] as const).map((x) => <button key={x || "all"} className={tab(split === x)} onClick={() => setSplit(x)}>{x || "all splits"}</button>)}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeAnnotated} onChange={(e) => setIncludeAnnotated(e.target.checked)} /> Include not-yet-reviewed</label>
        <button className="btn-ghost ml-auto" onClick={() => downloadExport(includeAnnotated).catch((e) => toast((e as Error).message, "error"))}>
          <Icon name="download" className="h-4 w-4" /> Export CSV
        </button>
      </div>
      <p className="text-xs text-ink/55">
        The predictions stored when each document was imported, against your gold annotation. <b>Span exact</b>: same characters. <b>Span overlap</b>: any overlap.
        <b> Skill set</b>: per document, the ESCO skills found vs annotated (unmapped mentions count only in the span scores).
      </p>
      {error ? <LoadError message={error} onRetry={() => void load()} /> : !data ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p>
        : Object.keys(data.results).length === 0 ? <p className="py-4 text-sm text-ink/55">No {includeAnnotated ? "annotated" : "reviewed"} samples{split ? ` in ${split}` : ""} yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-ink/55">
              <tr><th className="py-2 pr-3">Source</th><th className="pr-3">Docs</th>
                {["Span exact", "Span overlap", "Skill set"].map((h) => <th key={h} className="pr-3" colSpan={3}>{h} (P / R / F1)</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-ink/8">
              {Object.entries(data.results).sort(([a], [b]) => (a === "all" ? 1 : b === "all" ? -1 : a.localeCompare(b))).map(([src, r]) => (
                <tr key={src} className={src === "all" ? "font-semibold" : ""}>
                  <td className="py-2 pr-3 capitalize">{src}</td><td className="pr-3">{data.documents[src]}</td>
                  {[r.span_exact, r.span_overlap, r.skill_set].map((m, i) => (
                    <td key={i} className="pr-3" colSpan={3} title={`TP ${m.tp} · FP ${m.fp} · FN ${m.fn}`}>{f(m.precision)} / {f(m.recall)} / <b>{f(m.f1)}</b></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-ink/55">{data.note} Hover a cell for the counts. Report test-split figures in the thesis; use train/validation for tuning.</p>
        </div>
      )}
    </section>
  );
}
