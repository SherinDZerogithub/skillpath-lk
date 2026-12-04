import { useEffect, useState } from "react";
import { api, qs, Skill } from "../api";

type ProfileSkill = { skill_uri: string; label: string; source: string; confirmed: boolean };
type Profile = { email: string; full_name: string | null; github_username: string | null; postal_code: string | null;
  research_consent: boolean; skills: ProfileSkill[] };
type Suggestion = { source: string; ref: string; text: string; confidence: number; method: string;
  options: { uri: string; label: string }[] };

export default function ProfilePage() {
  const [p, setP] = useState<Profile | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Skill[]>([]);
  const [tab, setTab] = useState<"github" | "linkedin" | "certificate">("github");
  const [linkedin, setLinkedin] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [method, setMethod] = useState("");
  const [msg, setMsg] = useState("");

  const load = () => api<Profile>("/profile").then(setP);
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const t = setTimeout(() => api<Skill[]>("/skills/search" + qs({ q })).then(setHits).catch(() => setHits([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!p) return null;
  const save = (patch: Partial<Profile>) => api("/profile", { method: "PATCH", json: patch }).then(load);
  const addSkill = (uri: string) => api("/profile/skills", { method: "POST", json: { skill_uri: uri } }).then(load);
  const remove = (uri: string) => api("/profile/skills" + qs({ skill_uri: uri }), { method: "DELETE" }).then(load);

  async function extract() {
    setMsg(""); setSuggestions([]);
    try {
      let r: { method: string; suggestions: Suggestion[] };
      if (tab === "github") r = await api("/profile/extract/github", { method: "POST" });
      else if (tab === "linkedin") r = await api("/profile/extract/linkedin", { method: "POST", json: { text: linkedin } });
      else {
        if (!file) throw new Error("Choose a certificate PDF first");
        const fd = new FormData();
        fd.append("file", file);
        r = await api("/profile/extract/certificate", { method: "POST", body: fd });
      }
      setMethod(r.method);
      setSuggestions(r.suggestions.filter((s) => s.options.length > 0));
      if (!r.suggestions.length) setMsg("No skills found in that source.");
    } catch (e) { setMsg((e as Error).message); }
  }

  async function confirm(s: Suggestion, uri: string) {
    await api("/profile/skills/confirm", { method: "POST",
      json: { skill_uri: uri, source: s.source, evidence_text: s.text, confidence: s.confidence } });
    setSuggestions((all) => all.filter((x) => x !== s));
    load();
  }

  const have = new Set(p.skills.map((s) => s.skill_uri));
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card space-y-4">
        <h2 className="h1">My skills ({have.size})</h2>
        <div className="flex flex-wrap gap-2">
          {p.skills.map((s) => (
            <span key={s.skill_uri + s.source} className="chip">
              {s.label} <span className="text-slate-400">· {s.source}</span>
              <button aria-label={`Remove ${s.label}`} className="text-slate-400 hover:text-red-600" onClick={() => remove(s.skill_uri)}>×</button>
            </span>
          ))}
          {!p.skills.length && <p className="text-sm text-slate-500">Add skills by searching, or import them from your evidence.</p>}
        </div>
        <div className="relative">
          <input className="input" placeholder="Search ESCO skills, e.g. Python" value={q} onChange={(e) => setQ(e.target.value)} />
          {hits.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-white shadow">
              {hits.map((h) => (
                <li key={h.uri}>
                  <button className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:text-slate-400" disabled={have.has(h.uri)}
                          onClick={() => { addSkill(h.uri); setQ(""); }}>{h.label}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
          <label className="text-sm">GitHub username
            <input className="input mt-1" defaultValue={p.github_username ?? ""} onBlur={(e) => save({ github_username: e.target.value || null })} />
          </label>
          <label className="text-sm">Postal code (for nearby peer sessions)
            <input className="input mt-1" defaultValue={p.postal_code ?? ""} onBlur={(e) => save({ postal_code: e.target.value || null })} />
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={p.research_consent} onChange={(e) => save({ research_consent: e.target.checked })} />
            I consent to my anonymised data being used in the final-year research evaluation.
          </label>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="h1">Import from your evidence</h2>
        <div className="flex gap-2">
          {(["github", "linkedin", "certificate"] as const).map((t) => (
            <button key={t} className={tab === t ? "btn" : "btn-ghost"} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        {tab === "github" && <p className="text-sm text-slate-500">Reads your public repositories' languages, topics and READMEs.</p>}
        {tab === "linkedin" && (
          <textarea className="input h-32" placeholder="Paste the Skills, Experience and Licenses sections of your own LinkedIn profile"
                    value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
        )}
        {tab === "certificate" && <input type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
        <button className="btn" onClick={extract}>Find skills</button>
        {msg && <p className="text-sm text-slate-600">{msg}</p>}
        {suggestions.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">Found by {method}. Confirm the ones that are really yours.</p>
            {suggestions.map((s, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
                <span className="font-medium">“{s.text}”</span>
                <span className="text-xs text-slate-400">{s.ref}</span>
                {s.options.map((o) => (
                  <button key={o.uri} className="btn-ghost" disabled={have.has(o.uri)} onClick={() => confirm(s, o.uri)}>
                    ✓ {o.label}
                  </button>
                ))}
                <button className="text-xs text-slate-400" onClick={() => setSuggestions((a) => a.filter((x) => x !== s))}>dismiss</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
