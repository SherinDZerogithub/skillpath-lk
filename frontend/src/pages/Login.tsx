import { useState } from "react";
import { api, setToken } from "../api";

export default function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!sent) {
        await api("/auth/request-otp", { method: "POST", json: { email } });
        setSent(true);
      } else {
        const r = await api<{ access_token: string }>("/auth/verify-otp", { method: "POST", json: { email, code } });
        setToken(r.access_token);
        onSignedIn();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <div>
          <h1 className="h1">SkillPath LK</h1>
          <p className="text-sm text-slate-500">Sign in with your University of Sri Jayewardenepura e-mail.</p>
        </div>
        <input className="input" type="email" required placeholder="you@sjp.ac.lk" value={email}
               disabled={sent} onChange={(e) => setEmail(e.target.value)} />
        {sent && (
          <input className="input tracking-widest" inputMode="numeric" maxLength={6} required placeholder="6-digit code"
                 value={code} onChange={(e) => setCode(e.target.value)} />
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn w-full" disabled={busy}>{sent ? "Sign in" : "Send code"}</button>
        {sent && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setSent(false)}>Use a different e-mail</button>}
      </form>
    </div>
  );
}
