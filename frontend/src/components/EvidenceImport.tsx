import { useMemo, useState } from "react";
import { api } from "../api";
import { cleanGithubUser, isValidGithubUser, stripGithubPrefix } from "../githubUser";
import { ExternalLink, Icon } from "../ui";

type Tab = "github" | "linkedin" | "certificate";
type Evidence = { source: string; ref: string; url: string; kind: "skill" | "language" | "topic" | "text"; snippet: string };
export type Suggestion = {
  key: string; text: string; texts: string[]; options: { uri: string; label: string }[]; preferred: string[];
  confidence: number; method: string; mentions: number; evidence: Evidence[];
};
type Result = { method: string; suggestions: Suggestion[]; documents: { source: string; ref: string; url: string }[] };
type TabState = { result: Result | null; selected: Record<string, string[]>; hidden: string[]; filter: string | null };

const EMPTY: TabState = { result: null, selected: {}, hidden: [], filter: null };
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "github", label: "GitHub", hint: "Repositories" },
  { id: "linkedin", label: "LinkedIn", hint: "Your LinkedIn file" },
  { id: "certificate", label: "Certificate", hint: "PDF or image" },
];
const UNIT: Record<Tab, [string, string]> = {
  github: ["repository", "repositories"], linkedin: ["section", "sections"], certificate: ["file", "files"],
};

function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function GitHubMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** Highlights the words the extractor matched inside an evidence snippet. */
function Highlight({ text, words }: { text: string; words: string[] }) {
  const parts = useMemo(() => {
    const esc = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!esc.length) return [text];
    return text.split(new RegExp(`(${esc.join("|")})`, "gi"));
  }, [text, words]);
  const lower = new Set(words.map((w) => w.toLowerCase()));
  return <>{parts.map((p, i) => lower.has(p.toLowerCase())
    ? <mark key={i} className="rounded bg-sun-100 px-0.5 text-ink">{p}</mark> : <span key={i}>{p}</span>)}</>;
}

function whereFound(s: Suggestion): string {
  const refs = s.evidence.length;
  const kind = s.evidence[0]?.kind;
  if (kind === "skill") return refs === 1 ? "In your LinkedIn skills list" : `In your LinkedIn skills and ${refs - 1} more section${refs > 2 ? "s" : ""}`;
  const what = kind === "language" ? "Repository language" : kind === "topic" ? "Repository topic" : "Mentioned";
  if (s.evidence[0]?.source === "linkedin") return refs === 1 ? `${what} in ${s.evidence[0].ref}` : `${what} in ${refs} sections`;
  if (s.evidence[0]?.source !== "github") return s.mentions > 1 ? `${what} ${s.mentions} times` : what;
  return refs === 1 ? `${what} in ${s.evidence[0].ref}` : `${what} in ${refs} repositories`;
}

export default function EvidenceImport({ have, githubUsername, onChanged }: {
  have: Set<string>; githubUsername: string | null; onChanged: () => void;
}) {
  const [tab, setTab] = useState<Tab>("github");
  const [state, setState] = useState<Record<Tab, TabState>>({ github: EMPTY, linkedin: EMPTY, certificate: EMPTY });
  const [busy, setBusy] = useState<"" | "scan" | "add">("");
  const [error, setError] = useState<{ tab: Tab; text: string } | null>(null);
  const [notice, setNotice] = useState<{ tab: Tab; text: string } | null>(null);
  const [username, setUsername] = useState(githubUsername ?? "");
  const [editingUser, setEditingUser] = useState(!githubUsername);
  const [liFile, setLiFile] = useState<File | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showHave, setShowHave] = useState(false);

  const cur = state[tab];
  const patch = (t: Tab, p: Partial<TabState>) => setState((s) => ({ ...s, [t]: { ...s[t], ...p } }));

  async function scan(refresh = false) {
    const t = tab;
    setError(null); setNotice(null); setBusy("scan"); setOpen(null); setShowHave(false);
    try {
      let r: Result;
      if (t === "github") {
        const name = cleanGithubUser(username);
        if (!name) throw new Error("Type your GitHub username first.");
        if (!isValidGithubUser(name)) throw new Error("That doesn't look like a GitHub username.");
        setUsername(name);
        r = await api("/profile/extract/github", { method: "POST", json: { username: name, refresh } });
        setEditingUser(false);
        onChanged();   // the username is saved to the profile
      } else if (t === "linkedin") {
        if (!liFile) throw new Error("Choose your LinkedIn file first.");
        const fd = new FormData();
        fd.append("file", liFile);
        r = await api("/profile/extract/linkedin/file", { method: "POST", body: fd });
      } else {
        if (!file) throw new Error("Choose a certificate file first.");
        const fd = new FormData();
        fd.append("file", file);
        r = await api("/profile/extract/certificate", { method: "POST", body: fd });
      }
      const suggestions = r.suggestions.filter((s) => s.options.length > 0);
      const selected: Record<string, string[]> = {};
      for (const s of suggestions) selected[s.key] = s.preferred.filter((u) => !have.has(u));
      patch(t, { result: { ...r, suggestions }, selected, hidden: [], filter: null });
    } catch (e) {
      setError({ tab: t, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  const result = cur.result;
  const visible = (result?.suggestions ?? []).filter((s) => !cur.hidden.includes(s.key));
  // Already covered: everything it could mean is in the profile, or the obvious reading is, or (for a word
  // with several readings and no obvious one, like "ML") the student already chose one of them.
  const isHad = (s: Suggestion) => s.options.every((o) => have.has(o.uri)) ||
    (s.preferred.length > 0 ? s.preferred.every((u) => have.has(u)) : s.options.some((o) => have.has(o.uri)));
  const inFilter = (s: Suggestion) => !cur.filter || s.evidence.some((e) => e.ref === cur.filter);
  const pending = visible.filter((s) => !isHad(s) && inFilter(s));
  const already = visible.filter((s) => isHad(s) && inFilter(s));
  const chosen = (s: Suggestion) => (cur.selected[s.key] ?? []).filter((u) => !have.has(u));
  const toAdd = pending.filter((s) => chosen(s).length > 0);
  const addCount = new Set(toAdd.flatMap(chosen)).size;
  const countByRef = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of visible) if (!isHad(s)) for (const e of s.evidence) m[e.ref] = (m[e.ref] ?? 0) + 1;
    return m;
  }, [visible, have]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleRow(s: Suggestion) {
    const sel = chosen(s);
    if (sel.length) return patch(tab, { selected: { ...cur.selected, [s.key]: [] } });
    const pick = s.preferred.length ? s.preferred : s.options.length === 1 ? [s.options[0].uri] : [];
    if (!pick.length) return setOpen(s.key);  // ambiguous: show the choices instead of guessing
    patch(tab, { selected: { ...cur.selected, [s.key]: pick.filter((u) => !have.has(u)) } });
  }

  function toggleOption(s: Suggestion, uri: string) {
    const sel = cur.selected[s.key] ?? [];
    patch(tab, { selected: { ...cur.selected, [s.key]: sel.includes(uri) ? sel.filter((u) => u !== uri) : [...sel, uri] } });
  }

  function selectAll(on: boolean) {
    const next = { ...cur.selected };
    for (const s of pending) {
      next[s.key] = on ? (s.preferred.length ? s.preferred : s.options.length === 1 ? [s.options[0].uri] : next[s.key] ?? [])
        .filter((u) => !have.has(u)) : [];
    }
    patch(tab, { selected: next });
  }

  async function addSelected() {
    const t = tab;
    const seen = new Set<string>();
    const items = toAdd.flatMap((s) => chosen(s).filter((u) => !seen.has(u) && seen.add(u)).map((uri) => ({
      skill_uri: uri, source: s.evidence[0]?.source ?? t, confidence: s.confidence,
      evidence_text: s.evidence.map((e) => `${e.ref}: ${e.snippet}`).join(" | ").slice(0, 300),
    })));
    if (!items.length) return;
    setBusy("add"); setError(null);
    try {
      await api("/profile/skills/confirm-many", { method: "POST", json: { items } });
      patch(t, { hidden: [...cur.hidden, ...toAdd.map((s) => s.key)] });
      setNotice({ tab: t, text: `Added ${items.length} skill${items.length === 1 ? "" : "s"} to your profile.` });
      onChanged();
    } catch (e) {
      setError({ tab: t, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  const tabError = error?.tab === tab ? error.text : "";
  const tabNotice = notice?.tab === tab ? notice.text : "";
  const isDemo = username.startsWith("demo-");
  const ghName = cleanGithubUser(username);
  const ghInvalid = ghName !== "" && !isValidGithubUser(ghName);

  return (
    <section className="card flex min-w-0 flex-col gap-4">
      <div>
        <h2 className="h1">Import from your evidence</h2>
        <p className="mt-1 text-sm text-ink/55">We suggest skills; nothing is added until you tick it.</p>
      </div>

      <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl bg-paper p-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setOpen(null); }}
                  className={`rounded-lg px-3 py-2 text-sm transition ${tab === t.id
                    ? "bg-white font-medium text-brand-700 shadow-sm" : "text-ink/65 hover:text-ink"}`}>
            {t.label}
            <span className="block text-[11px] font-normal text-ink/40">{t.hint}</span>
          </button>
        ))}
      </div>

      {/* ---------- source input ---------- */}
      {tab === "github" && (editingUser ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); scan(); }}>
          <label htmlFor="gh-user" className="text-sm font-medium">Your GitHub username</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className={`flex min-w-0 flex-1 items-center rounded-lg border focus-within:ring-2 focus-within:ring-brand-500
                             ${ghInvalid ? "border-sun-400" : "border-ink/20"}`}>
              <span aria-hidden className="flex shrink-0 items-center gap-1.5 self-stretch border-r border-ink/10 px-3 text-sm text-ink/40">
                <GitHubMark /><span className="hidden sm:inline">github.com/</span>
              </span>
              <input id="gh-user" className="min-h-11 w-full min-w-0 rounded-r-lg px-3 py-2 text-base focus:outline-none sm:text-sm"
                     autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text"
                     aria-invalid={ghInvalid} aria-describedby={ghInvalid ? "gh-user-error gh-user-hint" : "gh-user-hint"}
                     placeholder="username" value={username} onChange={(e) => setUsername(stripGithubPrefix(e.target.value))} />
            </div>
            <button className="btn min-h-11 w-full sm:w-auto" disabled={busy !== "" || !ghName || ghInvalid}>
              {busy === "scan" && <Spinner />} Scan
            </button>
          </div>
          {ghInvalid && <p id="gh-user-error" className="text-xs text-sun-700">That doesn't look like a GitHub username.</p>}
          <p id="gh-user-hint" className="text-xs text-ink/55">
            Only public repositories are read: their languages, topics and README files. Nothing is posted to GitHub.
            {githubUsername && <> <button type="button" className="text-brand-600 hover:underline"
              onClick={() => { setUsername(githubUsername); setEditingUser(false); }}>Cancel</button></>}
          </p>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ink/10 p-3">
          {isDemo ? (
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-paper text-ink/55"><GitHubMark className="h-5 w-5" /></span>
          ) : (
            <img src={`https://github.com/${encodeURIComponent(username)}.png?size=80`} alt="" className="h-10 w-10 rounded-full bg-paper"
                 onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">@{username}{isDemo && <span className="ml-2 rounded bg-sun-100 px-1.5 text-[11px] text-sun-700">demo profile</span>}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/55">
              {isDemo ? <span>Offline demo repositories</span>
                : <a className="min-w-0 truncate hover:underline" href={`https://github.com/${username}`} target="_blank" rel="noreferrer">github.com/{username} ↗</a>}
              <button type="button" className="btn-ghost min-h-8 px-3 py-1 text-xs text-brand-700 pointer-coarse:min-h-11"
                      aria-label="Change GitHub username" onClick={() => setEditingUser(true)}>change</button>
            </div>
          </div>
          <button className="btn min-h-11 w-full sm:w-auto sm:min-w-38" disabled={busy !== ""} onClick={() => scan(!!result)}>
            {busy === "scan" ? <><Spinner /> Scanning…</> : result ? "Scan again" : "Scan repositories"}
          </button>
        </div>
      ))}

      {tab === "linkedin" && (
        <div className="space-y-3">
          <p className="text-sm text-ink/65">
            Download your own data from LinkedIn and upload it here. We never log in to LinkedIn or read anything else.
          </p>
          <div className="grid items-start gap-2 sm:grid-cols-2">
            <details className="group rounded-xl border border-ink/10 p-3 text-sm open:border-brand-200 open:bg-brand-50/30">
              <summary className="cursor-pointer list-none">
                <span className="font-medium">Profile PDF</span>
                <span className="ml-2 rounded bg-paper px-1.5 py-0.5 text-[11px] text-ink/65">instant</span>
                <span className="block text-xs text-brand-600 group-open:hidden">How to get it ▸</span>
              </summary>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-ink/65">
                <li>Open your LinkedIn profile.</li>
                <li>Click <b>Resources</b> (or <b>More</b>) under your name.</li>
                <li>Click <b>Save to PDF</b> and upload that file.</li>
              </ol>
            </details>
            <details className="group rounded-xl border border-ink/10 p-3 text-sm open:border-brand-200 open:bg-brand-50/30">
              <summary className="cursor-pointer list-none">
                <span className="font-medium">Data export ZIP</span>
                <span className="ml-2 rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] text-leaf-800">most accurate</span>
                <span className="block text-xs text-brand-600 group-open:hidden">How to get it ▸</span>
              </summary>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-ink/65">
                <li><b>Me → Settings &amp; Privacy → Data privacy</b>.</li>
                <li><b>Get a copy of your data</b> → <b>Want something in particular?</b></li>
                <li>Tick Profile, Positions, Skills, Certifications, Education → <b>Request archive</b>.</li>
                <li>LinkedIn e-mails you a download link (often within minutes). Upload the ZIP as it is.</li>
              </ol>
            </details>
          </div>
          <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition
                            ${liFile ? "border-brand-300 bg-brand-50/50" : "border-ink/20 hover:border-brand-300 hover:bg-paper"}`}>
            <input type="file" className="sr-only" accept=".zip,.pdf,.csv,application/zip,application/pdf,text/csv"
                   onChange={(e) => setLiFile(e.target.files?.[0] ?? null)} />
            {liFile ? <><span className="font-medium">{liFile.name}</span><span className="text-xs text-ink/55">Click to choose a different file</span></>
              : <><span className="font-medium text-brand-700">Choose your LinkedIn file</span><span className="text-xs text-ink/55">Profile PDF or data export ZIP</span></>}
          </label>
          <div className="flex justify-end">
            <button className="btn flex items-center gap-2" disabled={busy !== "" || !liFile} onClick={() => scan()}>
              {busy === "scan" && <Spinner />} Find skills
            </button>
          </div>
        </div>
      )}

      {tab === "certificate" && (
        <div className="space-y-2">
          <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm transition
                            ${file ? "border-brand-300 bg-brand-50/50" : "border-ink/20 hover:border-brand-300 hover:bg-paper"}`}>
            <input type="file" className="sr-only" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {file ? <><span className="font-medium">{file.name}</span><span className="text-xs text-ink/55">Click to choose a different file</span></>
              : <><span className="font-medium text-brand-700">Choose a certificate</span><span className="text-xs text-ink/55">PDF or image, up to 5 MB</span></>}
          </label>
          <div className="flex justify-end">
            <button className="btn flex items-center gap-2" disabled={busy !== "" || !file} onClick={() => scan()}>
              {busy === "scan" && <Spinner />} Read certificate
            </button>
          </div>
        </div>
      )}

      {/* ---------- messages ---------- */}
      {tabError && <div role="alert" className="rounded-lg border border-sun-200 bg-sun-50 p-3 text-sm text-sun-700">{tabError}</div>}
      {tabNotice && (
        <div role="status" className="flex items-center justify-between rounded-lg border border-leaf-200 bg-leaf-50 p-3 text-sm text-leaf-900">
          <span>✓ {tabNotice}</span>
          <button className="text-leaf-700 hover:underline" onClick={() => setNotice(null)}>OK</button>
        </div>
      )}

      {busy === "scan" && (
        <div className="space-y-2" aria-live="polite">
          <p className="flex items-center gap-2 text-sm text-ink/55"><Spinner />
            {tab === "github" ? "Reading your public repositories… this takes a few seconds." : "Looking for skills…"}</p>
          {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-paper" />)}
        </div>
      )}

      {/* ---------- results ---------- */}
      {busy !== "scan" && result && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm">
              <span className="font-semibold">{pending.length} new skill{pending.length === 1 ? "" : "s"}</span>
              <span className="text-ink/55"> found in {result.documents.length} {UNIT[tab][result.documents.length === 1 ? 0 : 1]}
                {already.length > 0 && <> · {already.length} already in your profile</>}</span>
            </p>
            <span className="text-[11px] text-ink/40" title="How the suggestions were found">
              matched with {result.method === "distilbert" ? "DistilBERT + ESCO" : "the ESCO skill dictionary"}
            </span>
          </div>

          {tab === "github" && result.documents.length > 1 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Filter by repository">
              {[null, ...result.documents.map((d) => d.ref)].map((ref) => (
                <button key={ref ?? "*"} onClick={() => patch(tab, { filter: ref })}
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${cur.filter === ref
                          ? "border-brand-600 bg-brand-600 text-white" : "border-ink/10 text-ink/65 hover:border-ink/40"}`}>
                  {ref ?? "All repositories"}
                  {ref && <span className={cur.filter === ref ? "text-brand-200" : "text-ink/40"}> {countByRef[ref] ?? 0}</span>}
                </button>
              ))}
            </div>
          )}

          {pending.length === 0 && (
            <p className="rounded-xl bg-paper p-4 text-center text-sm text-ink/55">
              {visible.length ? "Nothing new here. Everything found is already in your profile." : "No skills were found in this source."}
            </p>
          )}

          {pending.length > 0 && (
            <div className="flex items-center gap-3 text-xs text-ink/55">
              <button className="text-brand-600 hover:underline pointer-coarse:px-3 pointer-coarse:py-2" onClick={() => selectAll(true)}>Tick suggested</button>
              <button className="text-brand-600 hover:underline pointer-coarse:px-3 pointer-coarse:py-2" onClick={() => selectAll(false)}>Untick all</button>
              <span className="ml-auto">Tick the skills that are really yours</span>
            </div>
          )}

          <ul className="flex flex-col gap-2">
            {pending.map((s) => {
              const sel = chosen(s);
              const ambiguous = s.options.length > 1;
              const expanded = open === s.key;
              const kind = s.evidence[0]?.kind;
              return (
                <li key={s.key} className={`rounded-xl border transition ${sel.length ? "border-brand-300 bg-brand-50/40" : "border-ink/10"}`}>
                  <div className="flex items-start gap-3 p-3">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-brand-600" checked={sel.length > 0}
                           aria-label={`Add ${s.options.map((o) => o.label).join(" or ")}`} onChange={() => toggleRow(s)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {ambiguous
                          ? <span className="font-medium">“{s.text}” <span className="font-normal text-ink/55">could mean…</span></span>
                          : <span className="font-medium">{s.options[0].label}</span>}
                        {kind !== "text"
                          ? <span className="rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] text-leaf-800">{kind === "skill" ? "listed skill" : kind}</span>
                          : !ambiguous && s.preferred.length === 0 && <span className="rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-700">check this</span>}
                      </div>
                      <p className="mt-0.5 text-xs text-ink/55">
                        {!ambiguous && s.text.toLowerCase() !== s.options[0].label.toLowerCase() && <>Found as “{s.text}” · </>}
                        {whereFound(s)}
                        {" · "}<button className="text-brand-600 hover:underline pointer-coarse:px-3 pointer-coarse:py-2" onClick={() => setOpen(expanded ? null : s.key)}>
                        {expanded ? "hide" : "show where"}</button>
                      </p>
                      {ambiguous && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {s.options.map((o) => {
                            const on = sel.includes(o.uri), had = have.has(o.uri);
                            return (
                              <button key={o.uri} disabled={had} onClick={() => toggleOption(s, o.uri)}
                                      className={`rounded-full border px-2.5 py-1 text-xs transition pointer-coarse:px-3 pointer-coarse:py-2 disabled:opacity-50 ${on
                                        ? "border-brand-600 bg-brand-600 text-white" : "border-ink/20 bg-white hover:border-brand-400"}`}>
                                {on ? "✓ " : ""}{o.label}{had && " (have it)"}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {expanded && (
                        <ul className="mt-2 space-y-1.5 border-l-2 border-ink/10 pl-3">
                          {s.evidence.map((e) => (
                            <li key={e.ref} className="text-xs">
                              <span className="font-medium text-ink/80">
                                {e.url ? <ExternalLink url={e.url} className="hover:underline">{e.ref} ↗</ExternalLink> : e.ref}
                              </span>
                              <span className="block text-ink/55"><Highlight text={e.snippet} words={s.texts} /></span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <button className="hit-44 rounded p-1 text-ink/40 hover:bg-paper hover:text-ink/65" title="Not mine, hide it"
                            aria-label={`Hide ${s.text}`} onClick={() => patch(tab, { hidden: [...cur.hidden, s.key] })}><Icon name="x" className="h-4 w-4" /></button>
                  </div>
                </li>
              );
            })}
          </ul>

          {already.length > 0 && (
            <div className="text-xs text-ink/55">
              <button className="hover:underline" onClick={() => setShowHave(!showHave)}>
                {showHave ? "▾" : "▸"} {already.length} already in your profile
              </button>
              {showHave && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {already.map((s) => <span key={s.key} className="chip text-ink/55">✓ {s.options.filter((o) => have.has(o.uri)).map((o) => o.label).join(", ")}</span>)}
                </div>
              )}
            </div>
          )}

          {pending.length > 0 && (
            <div className="sticky bottom-0 -mx-6 -mb-6 flex items-center justify-between gap-3 rounded-b-3xl border-t border-ink/10 bg-white/95 px-6 py-3 backdrop-blur">
              <span className="text-sm text-ink/65">{toAdd.length} of {pending.length} ticked</span>
              <button className="btn flex items-center gap-2" disabled={!addCount || busy !== ""} onClick={addSelected}>
                {busy === "add" && <Spinner />}
                Add {addCount || ""} skill{addCount === 1 ? "" : "s"} to my profile
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
