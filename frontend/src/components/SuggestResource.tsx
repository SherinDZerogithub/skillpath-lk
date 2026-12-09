import { FormEvent, useState } from "react";
import { api } from "../api";

export default function SuggestResource({ skillUri, label, buttonText = "No resources yet. Suggest one?" }: {
  skillUri: string; label: string; buttonText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      await api("/resources/suggest", { method: "POST", json: { title: title.trim(), url: url.trim(), skill_uri: skillUri, why: why.trim() || undefined } });
      setSent(true);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  if (sent) return <p role="status" className="mt-2 text-sm text-ink/55">Thanks. The Career Guidance Unit will check it before it appears.</p>;
  return <div className="mt-2">
    <button type="button" className="text-left text-xs font-semibold text-brand-600 hover:underline" onClick={() => setOpen(!open)}>{buttonText}</button>
    {open && <form onSubmit={submit} className="mt-3 space-y-3 rounded-2xl bg-paper p-4">
      <p className="text-sm text-ink/55">Suggest a resource for {label}.</p>
      <label className="block text-sm font-semibold">Title<input required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} className="input mt-1 w-full" /></label>
      <label className="block text-sm font-semibold">URL<input required type="url" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} className="input mt-1 w-full" placeholder="https://" /></label>
      <label className="block text-sm font-semibold">Why is it good? (optional)<textarea maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} className="input mt-1 w-full" rows={2} /></label>
      {error && <p role="alert" className="text-sm text-hib-700">{error}</p>}
      <button disabled={busy} className="btn">{busy ? "Sending…" : "Send suggestion"}</button>
    </form>}
  </div>;
}
