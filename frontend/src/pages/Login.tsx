import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, Career, setToken } from "../api";
import { Icon, Logo, Spinner } from "../ui";

export default function Login({ onSignedIn, sessionExpired = false, returnTo = "/profile" }: { onSignedIn: () => Promise<void>; sessionExpired?: boolean; returnTo?: string }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [careerCount, setCareerCount] = useState<number | null>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const code = digits.join("");
  const careerMessage = careerCount === null
    ? "See how close you are to popular IT careers, with Sri Lankan salary data where available"
    : `See how close you are to ${careerCount} IT careers, with Sri Lankan salary data where available`;

  useEffect(() => {
    api<Career[]>("/careers").then((careers) => setCareerCount(careers.length)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode() {
    setError(""); setBusy(true);
    try {
      await api("/auth/request-otp", { method: "POST", json: { email } });
      setSent(true); setWait(30); setDigits(Array(6).fill(""));
      setTimeout(() => boxes.current[0]?.focus(), 50);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function verify(c = code) {
    if (c.length !== 6) return;
    setError(""); setBusy(true);
    try {
      const r = await api<{ access_token: string }>("/auth/verify-otp", { method: "POST", json: { email, code: c } });
      setToken(r.access_token);
      await onSignedIn();
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setDigits(Array(6).fill(""));
      setTimeout(() => boxes.current[0]?.focus(), 50);
    } finally { setBusy(false); }
  }

  function typeDigit(i: number, raw: string) {
    let clean = raw.replace(/\D/g, "");
    if (!clean) return setDigits((d) => d.map((x, j) => (j === i ? "" : x)));
    // Typing over a filled box gives "old+new" (or "new+old"): keep only the new digit.
    if (clean.length === 2 && digits[i]) clean = clean[0] === digits[i] ? clean[1] : clean[0];
    const next = [...digits];
    for (let k = 0; k < clean.length && i + k < 6; k++) next[i + k] = clean[k];
    setDigits(next);
    const focus = Math.min(i + clean.length, 5);
    boxes.current[focus]?.focus();
    if (next.every(Boolean)) verify(next.join(""));
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Story panel */}
      <aside className="relative hidden overflow-hidden bg-brand-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <svg className="absolute inset-0 h-full w-full opacity-25" viewBox="0 0 600 800" preserveAspectRatio="none" aria-hidden>
          <path d="M-20 760 C 160 720, 120 560, 300 520 S 480 330, 620 300" fill="none" stroke="white" strokeWidth="3" strokeDasharray="2 14" strokeLinecap="round" />
          <path d="M-20 420 C 120 400, 200 300, 340 240 S 520 120, 640 60" fill="none" stroke="#f5b82e" strokeWidth="3" strokeDasharray="2 14" strokeLinecap="round" />
        </svg>
        <div className="relative flex items-center gap-3">
          <Logo className="h-10 w-10" />
          <span className="display text-xl">SkillPath LK</span>
        </div>
        <div className="relative max-w-md">
          <h1 className="display text-5xl leading-[1.05]">Find the IT career that fits what you already know.</h1>
          <ul className="mt-8 space-y-4 text-base text-white/85">
            {[
              ["github", "Pull your skills straight from GitHub, LinkedIn and certificates"],
              ["careers", careerMessage],
              ["roadmap", "Follow a step-by-step roadmap, and learn alongside other students"],
            ].map(([icon, text]) => (
              <li key={icon} className="flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/12"><Icon name={icon as "github"} className="h-4 w-4" /></span>
                <span className="pt-1">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative rounded-2xl bg-white/10 p-4 backdrop-blur">
          <p className="mb-3 text-xs font-semibold text-white/70">How it works</p>
          <div className="relative grid grid-cols-3">
            <svg className="pointer-events-none absolute inset-x-0 top-[18px] h-px w-full" aria-hidden>
              <line x1="16.67%" y1="0.5" x2="83.33%" y2="0.5" stroke="white" strokeOpacity=".65" strokeWidth="1" strokeDasharray="2 8" />
            </svg>
            <span aria-hidden className="how-it-works-dot pointer-events-none absolute top-[14px] z-10 h-2 w-2 rounded-full bg-[#f5b82e]" />
            {([
              ["github", "Add your skills"],
              ["careers", "See your career matches"],
              ["roadmap", "Follow your roadmap"],
            ] as const).map(([icon, label]) => (
              <div key={icon} className="relative z-[1] flex flex-col items-center gap-2 text-center">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-white/12"><Icon name={icon} className="h-4 w-4" /></span>
                <span className="text-xs text-white/85">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Form */}
      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="h-10 w-10" /><span className="display text-xl">SkillPath LK</span>
          </div>
          <p className="mb-6 rounded-xl bg-brand-50 p-3 text-sm text-brand-800 lg:hidden">{careerMessage}</p>

          {sessionExpired && <p role="status" className="mb-5 rounded-xl bg-brand-50 p-3 text-sm text-brand-800">Your session has expired. Sign in again to continue.</p>}

          {!sent ? (
            <form onSubmit={(e) => { e.preventDefault(); sendCode(); }} className="space-y-5">
              <div>
                <h2 className="display text-3xl">Sign in</h2>
                <p className="mt-2 text-ink/60">Use your University of Sri Jayewardenepura e-mail. We'll send you a 6-digit code, no password needed.</p>
              </div>
              <input className="input py-3 text-base" type="email" required autoFocus placeholder="you@foc.sjp.ac.lk"
                     value={email} onChange={(e) => setEmail(e.target.value)} />
              {error && <p role="alert" className="text-sm text-hib-700">{error}</p>}
              <button className="btn w-full py-3 text-base" disabled={busy}>{busy && <Spinner />} Send code</button>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="space-y-5">
              <div>
                <h2 className="display text-3xl">Check your inbox</h2>
                <p className="mt-2 text-ink/60">Enter the code we sent to <b className="text-ink">{email}</b>. It expires in 10 minutes.</p>
              </div>
              <div className="flex justify-between gap-2" onPaste={(e) => { e.preventDefault(); typeDigit(0, e.clipboardData.getData("text")); }}>
                {digits.map((d, i) => (
                  <input key={i} ref={(el) => { boxes.current[i] = el; }} value={d} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"}
                         aria-label={`Digit ${i + 1}`} maxLength={6} disabled={busy}
                         onChange={(e) => typeDigit(i, e.target.value)}
                         onKeyDown={(e) => {
                           if (e.key === "Backspace" && !d && i > 0) {
                             e.preventDefault();
                             setDigits((ds) => ds.map((x, j) => (j === i - 1 ? "" : x)));
                             boxes.current[i - 1]?.focus();
                           }
                           if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus();
                           if (e.key === "ArrowRight" && i < 5) boxes.current[i + 1]?.focus();
                         }}
                         className={`h-14 w-full rounded-xl border-2 text-center font-display text-2xl font-bold transition focus:outline-none
                                     ${d ? "border-brand-500 bg-brand-50" : "border-ink/15 bg-white"} focus:border-brand-600 focus:ring-4 focus:ring-brand-100`} />
                ))}
              </div>
              {error && <p role="alert" className="text-sm text-hib-700">{error}</p>}
              <button className="btn w-full py-3 text-base" disabled={busy || code.length !== 6}>{busy && <Spinner />} Sign in</button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="font-medium text-ink/60 hover:text-ink" onClick={() => { setSent(false); setError(""); }}>
                  Use a different e-mail
                </button>
                <button type="button" className="font-semibold text-brand-600 disabled:text-ink/35" disabled={wait > 0 || busy} onClick={sendCode}>
                  {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
