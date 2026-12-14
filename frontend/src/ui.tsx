import { createContext, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react";

/* ---------------------------------------------------------------- icons */

type IconName = "skills" | "careers" | "roadmap" | "peers" | "review" | "search" | "check" | "plus" | "x" | "logout" | "info" | "refresh" | "bell"
  | "external" | "pin" | "chevron" | "spark" | "github" | "flag" | "send" | "chat"
  | "code" | "database" | "brain" | "layers" | "shield" | "grid" | "lock" | "star" | "trophy" | "gear" | "key" | "user" | "download" | "heart";

const PATHS: Record<IconName, ReactNode> = {
  bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  skills: <><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></>,
  careers: <><rect x="3" y="7" width="18" height="13" rx="2.5" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" /></>,
  roadmap: <><path d="M5 20c5 0 3-7 7-7s3-6 7-6" /><circle cx="5" cy="20" r="1.6" /><circle cx="19" cy="7" r="2.2" /></>,
  peers: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.4-.2 4 1.3 4.6 4" /></>,
  review: <><path d="M12 3l7 3v5.5c0 4.3-3 7.8-7 9.5-4-1.7-7-5.2-7-9.5V6z" /><path d="M8.8 12.2l2.2 2.2 4.4-4.6" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>,
  check: <><path d="M5 12.5l4.5 4.5L19 7.5" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  x: <><path d="M6 6l12 12M18 6L6 18" /></>,
  logout: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 16l-4-4 4-4M5 12h11" /></>,
  external: <><path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></>,
  pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  chevron: <><path d="M9 6l6 6-6 6" /></>,
  spark: <><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" /></>,
  github: <><path d="M9 19c-4 1.3-4-2-6-2.5M15 21v-3.4a3 3 0 0 0-.8-2.3c2.8-.3 5.8-1.4 5.8-6.2a4.8 4.8 0 0 0-1.3-3.4 4.5 4.5 0 0 0-.1-3.3s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.6 2.1 5.6 2.4 5.6 2.4a4.5 4.5 0 0 0-.1 3.3A4.8 4.8 0 0 0 4.2 9.1c0 4.8 3 5.9 5.8 6.2a3 3 0 0 0-.8 2.3V21" /></>,
  flag: <><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></>,
  send: <><path d="M4 12l16-8-6 16-2.5-6.5z" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4z" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L19 4M16 7l2.5 2.5M14 9l2 2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  download: <><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /></>,
  star: <><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.8l-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z" /></>,
  heart: <><path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4" /></>,
  code: <><path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15" /></>,
  database: <><ellipse cx="12" cy="6" rx="7" ry="2.8" /><path d="M5 6v12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8" /></>,
  brain: <><circle cx="12" cy="12" r="2.5" /><circle cx="5" cy="6" r="1.8" /><circle cx="19" cy="6" r="1.8" /><circle cx="5" cy="18" r="1.8" /><circle cx="19" cy="18" r="1.8" /><path d="M6.4 7.2l3.8 3M17.6 7.2l-3.8 3M6.4 16.8l3.8-3M17.6 16.8l-3.8-3" /></>,
  layers: <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>,
  shield: <><path d="M12 3l7 3v5.5c0 4.3-3 7.8-7 9.5-4-1.7-7-5.2-7-9.5V6z" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>,
};

export function Icon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden>{PATHS[name]}</svg>
  );
}

/** Run a lightweight refresh only while the page is visible. */
export function usePolling(fn: () => void, ms: number, enabled: boolean) {
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; }, [fn]);
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const clear = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; };
    const start = (refresh: boolean) => {
      clear();
      if (document.visibilityState !== "visible") return;
      if (refresh) fnRef.current();
      timer = window.setInterval(() => fnRef.current(), ms);
    };
    const onVisibility = () => start(document.visibilityState === "visible");
    start(false);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clear(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [ms, enabled]);
}

/** Track a media query and update when the viewport crosses its breakpoint. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Full-screen mobile sheet with focus and scroll handling. */
export function Sheet({ title, onClose, returnFocusTo, children }: {
  title: string; onClose: () => void; returnFocusTo?: HTMLElement | null; children: ReactNode;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousFocus = returnFocusTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [returnFocusTo]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-paper" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="flex shrink-0 items-center justify-between border-b border-ink/10 bg-white px-4 py-3">
        <h2 id={titleId} className="font-display text-lg font-bold">{title}</h2>
        <button ref={closeRef} type="button" aria-label="Close" className="rounded-full p-2 hover:bg-paper" onClick={onClose}>
          <Icon name="x" className="h-5 w-5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[env(safe-area-inset-bottom)]">{children}</div>
    </div>
  );
}

export const EVIDENCE_SOURCES = new Set(["github", "linkedin", "certificate"]);
const EVIDENCE_LABELS: Record<string, string> = { github: "GitHub", linkedin: "LinkedIn", certificate: "a certificate" };
export function EvidenceBadge({ sources, iconOnly = false }: { sources: string[]; iconOnly?: boolean }) {
  const backed = [...new Set(sources.filter((source) => EVIDENCE_SOURCES.has(source)))];
  if (!backed.length) return null;
  const places = backed.map((source) => EVIDENCE_LABELS[source]);
  const where = places.length === 1 ? places[0] : `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}`;
  const label = `Found in ${where}`;
  return <span title={label} aria-label={label} className={`inline-flex items-center gap-1 rounded-full bg-leaf-50 font-semibold text-leaf-700 ${iconOnly ? "p-1" : "px-2 py-0.5 text-[11px]"}`}>
    <Icon name="review" className="h-3.5 w-3.5" />{!iconOnly && "Evidence"}
  </span>;
}

export function Logo({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="10" fill="#0e7c74" />
      <path d="M8 24c4 0 4-6 8-6s4-6 8-6" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeDasharray="0.1 5.2" />
      <circle cx="24" cy="11" r="3.2" fill="#f5b82e" />
    </svg>
  );
}

/** Startup view shared visually with the static splash in index.html. */
export function AppSplash({ slow = false, error = false, onRetry }: { slow?: boolean; error?: boolean; onRetry?: () => void }) {
  return (
    <main className="app-splash">
      <div className="app-splash-content">
        <div className="app-splash-brand">
          <Logo className="h-10 w-10" />
          <span>SkillPath <span>LK</span></span>
        </div>
        {!error && <div className="app-splash-spinner" aria-hidden="true" />}
        {!error && <span className="app-splash-hidden" role="status">Loading SkillPath…</span>}
        {error ? <div style={{ maxWidth: 340 }}>
          <h1 style={{ margin: "0 0 8px", fontSize: 20 }}>Can&apos;t reach SkillPath</h1>
          <p style={{ margin: "0 0 18px", color: "#526071", lineHeight: 1.5 }}>Check your internet connection, then try again. Your session is still saved.</p>
          {onRetry && <button type="button" onClick={onRetry} style={{ border: 0, borderRadius: 999, padding: "10px 18px", background: "#0e7c74", color: "white", font: "inherit", fontWeight: 600, cursor: "pointer" }}>Try again</button>}
        </div> : slow && <div style={{ color: "#526071", fontSize: 14 }}>
          <p style={{ margin: "0 0 10px" }}>Still connecting…</p>
          {onRetry && <button type="button" onClick={onRetry} style={{ border: 0, borderRadius: 999, padding: "8px 15px", background: "#e4eeeb", color: "#17233b", font: "inherit", fontWeight: 600, cursor: "pointer" }}>Try again</button>}
        </div>}
      </div>
    </main>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function LoadError({ message, onRetry, retrying = false }: { message?: string; onRetry: () => void; retrying?: boolean }) {
  return <div className="card space-y-3" role="alert">
    <p className="font-semibold">We couldn't load this page. Check your connection and try again.</p>
    {message && <p className="text-sm text-ink/55">{message}</p>}
    <button className="btn-soft" onClick={onRetry} disabled={retrying}>{retrying && <Spinner />} Try again</button>
  </div>;
}

/* ---------------------------------------------------------------- progress ring */

export function Ring({ value, size = 44, stroke = 5, tone = "brand", children, "aria-label": ariaLabel }: {
  value: number; size?: number; stroke?: number; tone?: "brand" | "sun" | "light"; children?: ReactNode; "aria-label"?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  const color = { brand: "#0e7c74", sun: "#f5b82e", light: "#ffffff" }[tone];
  const track = tone === "light" ? "rgba(255,255,255,.22)" : "rgba(23,35,59,.08)";
  return (
    <div className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role={ariaLabel ? "img" : undefined} aria-label={ariaLabel}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
                strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: "stroke-dashoffset 700ms cubic-bezier(.2,.8,.2,1)" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function SkillsInfo() {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button type="button" aria-label="About these skills" aria-expanded={open} onClick={() => setOpen((v) => !v)}
              className="hit-44 grid h-7 w-7 place-items-center rounded-full text-ink/45 hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-600">
        <Icon name="info" className="h-4 w-4" />
      </button>
      {open && <span role="note" className="absolute top-full right-0 z-30 mt-2 w-64 rounded-xl border border-ink/10 bg-white p-3 text-left text-xs font-normal leading-relaxed text-ink/70 shadow-xl">
        Core skills come from ESCO, the European skills and occupations list. They're a guide to what the role involves, not a hiring checklist.
      </span>}
    </span>
  );
}

/* ---------------------------------------------------------------- page header */

export function PageHeader({ title, subtitle, aside }: { title: string; subtitle: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="display text-3xl sm:text-4xl">{title}</h1>
        <p className="mt-2 text-base text-ink/60">{subtitle}</p>
      </div>
      {aside}
    </div>
  );
}

/* ---------------------------------------------------------------- toasts */

type ToastAction = { label: string; run: () => void };
type Toast = { id: number; text: string; tone: "ok" | "info" | "error"; action?: ToastAction };
type Push = (text: string, tone?: Toast["tone"], action?: ToastAction) => void;
const ToastCtx = createContext<Push>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);
  const drop = useCallback((id: number) => setItems((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback<Push>((text, tone = "ok", action) => {
    const id = next.current++;
    setItems((t) => [...t.slice(-2), { id, text, tone, action }]);
  }, []);
  const polite = items.filter((t) => t.tone !== "error");
  const urgent = items.filter((t) => t.tone === "error");
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6">
        <div className="flex flex-col items-center gap-2" role="status" aria-live="polite" aria-atomic="false">
          {polite.map((t) => <ToastMessage key={t.id} toast={t} drop={drop} />)}
        </div>
        <div className="flex flex-col items-center gap-2" role="alert" aria-live="assertive" aria-atomic="false">
          {urgent.map((t) => <ToastMessage key={t.id} toast={t} drop={drop} />)}
        </div>
      </div>
    </ToastCtx.Provider>
  );
}

function ToastMessage({ toast: t, drop }: { toast: Toast; drop: (id: number) => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);
  const duration = t.action ? 7000 : 3200;
  const start = useCallback(() => {
    if (hovered.current || focused.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => drop(t.id), duration);
  }, [drop, duration, t.id]);
  const updatePause = () => {
    if (hovered.current || focused.current) {
      if (timer.current) clearTimeout(timer.current);
    } else start();
  };
  useEffect(() => { start(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [start]);
  const undoLabel = t.action && /^undo$/i.test(t.action.label) ? `Undo: ${t.text.replace(/^Removed\s+/i, "removed ")}` : t.action?.label;
  return (
    <div onMouseEnter={() => { hovered.current = true; updatePause(); }} onMouseLeave={() => { hovered.current = false; updatePause(); }}
         onFocus={() => { focused.current = true; updatePause(); }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { focused.current = false; updatePause(); } }}
         className={`pointer-events-auto flex animate-toast items-center gap-2.5 rounded-full py-2 pl-3 text-sm font-medium shadow-lg
                     ${t.action ? "pr-2" : "pr-5"} ${t.tone === "error" ? "bg-hib-700 text-white" : "bg-ink text-white"}`}>
      <span className={`grid h-6 w-6 place-items-center rounded-full ${t.tone === "error" ? "bg-white/20" : t.tone === "ok" ? "bg-sun-400 text-ink" : "bg-white/15"}`}>
        <Icon name={t.tone === "error" ? "x" : t.tone === "ok" ? "check" : "spark"} className="h-3.5 w-3.5" />
      </span>
      <span>{t.text}{t.action && <span className="sr-only">. Select {t.action.label} to reverse this action.</span>}</span>
      {t.action && (
        <button aria-label={undoLabel} className="ml-1 rounded-full bg-white/12 px-3.5 py-1.5 font-bold text-sun-300 transition hover:bg-white/20"
                onClick={() => { t.action!.run(); drop(t.id); }}>{t.action.label}</button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- confetti
   A one-off burst that answers "I finished this". Pure CSS; reduced-motion users get an instant fade. */
const BITS = ["#f5b82e", "#0e7c74", "#e0475f", "#2e9e5b", "#36a091", "#fbdc8a"];
export function Confetti({ pieces = 22 }: { pieces?: number }) {
  const [prefs] = usePrefs();
  if (!prefs.celebrations) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 z-20 overflow-visible">
      {Array.from({ length: pieces }, (_, i) => {
        const angle = (i / pieces) * Math.PI * 2 + (i % 3) * 0.3;
        const dist = 60 + (i % 5) * 18;
        return (
          <span key={i} className="confetti-bit" style={{
            background: BITS[i % BITS.length], left: "50%", top: "40%",
            ["--dx" as string]: `${Math.cos(angle) * dist}px`, ["--dy" as string]: `${Math.sin(angle) * dist - 30}px`,
            ["--rot" as string]: `${(i * 47) % 360}deg`, borderRadius: i % 2 ? "50%" : "2px", animationDelay: `${(i % 4) * 25}ms`,
          }} />
        );
      })}
    </span>
  );
}

/* ---------------------------------------------------------------- levels
   Points reward evidence, completed learning, peer sessions and choosing a goal. */
export const LEVELS = [
  { name: "Curious starter", from: 0 }, { name: "Builder", from: 30 }, { name: "Explorer", from: 90 },
  { name: "Pathfinder", from: 180 }, { name: "Trailblazer", from: 300 },
];
export function pointsFor(input: { evidenceSkills: number; roadmapDone: number; sessionsDone: number; hasGoal: boolean }): { total: number; parts: { label: string; points: number }[] } {
  const parts = [
    { label: "Skills backed by GitHub, LinkedIn or a certificate", points: input.evidenceSkills * 10 },
    { label: "Roadmap skills marked done", points: input.roadmapDone * 4 },
    { label: "Peer sessions completed", points: input.sessionsDone * 15 },
    { label: "Goal picked", points: input.hasGoal ? 5 : 0 },
  ];
  return { total: parts.reduce((sum, part) => sum + part.points, 0), parts };
}
export function levelFor(points: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].from) i++;
  const cur = LEVELS[i], nxt = LEVELS[i + 1];
  return { index: i + 1, name: cur.name, next: nxt, progress: nxt ? (points - cur.from) / (nxt.from - cur.from) : 1, toNext: nxt ? nxt.from - points : 0 };
}

/* ---------------------------------------------------------------- careers in plain words
   Written for first-year students who may not know what a "DevOps Engineer" is yet. */
// Keyed by display_name from GET /careers. Add an entry when a career is added, or the page falls back to generic text.
export const CAREER_INFO: Record<string, { icon: IconName; does: string; enjoy: string; tools: string[] }> = {
  "Software Engineer": { icon: "code", does: "Design and build the apps and systems people use every day, and fix them when they break.",
    enjoy: "you like solving puzzles and seeing your code turn into something real.", tools: ["Java", "Git", "SQL"] },
  "Web Developer": { icon: "grid", does: "Build websites and web apps, from what you see on screen to the server behind it.",
    enjoy: "you like making things look good and work smoothly in a browser.", tools: ["HTML and CSS", "JavaScript", "React"] },
  "Mobile Developer": { icon: "layers", does: "Create Android and iPhone apps that people carry around in their pocket.",
    enjoy: "you care about how an app feels in someone's hand.", tools: ["Kotlin", "Swift", "Flutter"] },
  "QA Engineer": { icon: "review", does: "Test software to catch bugs before users do, often by writing automated tests.",
    enjoy: "you notice small details and like breaking things to make them better.", tools: ["Selenium", "Appium", "Jira"] },
  "Data Analyst": { icon: "database", does: "Turn messy data into charts and clear answers that help a business decide what to do.",
    enjoy: "you enjoy spotting patterns and explaining them simply.", tools: ["Excel", "SQL", "Power BI"] },
  "Data Scientist": { icon: "brain", does: "Use statistics and machine learning to make predictions from data.",
    enjoy: "you like maths and asking what will happen next.", tools: ["Python", "pandas", "scikit-learn"] },
  "AI Engineer": { icon: "spark", does: "Build products that use AI, like chatbots, recommendations or image recognition.",
    enjoy: "you're curious about how machines learn and want to put it into real apps.", tools: ["Python", "PyTorch", "LLM APIs"] },
  "Cloud Engineer": { icon: "layers", does: "Set up and look after the servers and services apps run on, using AWS, Azure or Google Cloud.",
    enjoy: "you like knowing how everything connects behind the scenes.", tools: ["AWS", "Azure", "Linux"] },
  "DevOps Engineer": { icon: "roadmap", does: "Automate how code gets tested and released, so teams can ship quickly and safely.",
    enjoy: "you love automating boring jobs away.", tools: ["Docker", "Jenkins", "Kubernetes"] },
  "Cybersecurity Engineer": { icon: "shield", does: "Protect systems and data from attackers, and respond when something goes wrong.",
    enjoy: "you think like a detective and like staying one step ahead.", tools: ["Linux", "Wireshark", "Firewalls"] },
};

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/* ---------------------------------------------------------------- misc */

/** Stable soft colour for a label, used for listing tiles. */
const TILE = ["bg-brand-100 text-brand-800", "bg-sun-100 text-sun-700", "bg-hib-100 text-hib-700", "bg-leaf-100 text-leaf-700", "bg-sky-100 text-sky-800"];
export function tileColour(label: string) {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE[h % TILE.length];
}
export const initials = (label: string) =>
  label.replace(/\(.*?\)/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/* ---------------------------------------------------------------- skill groups
   ESCO gives us no handy categories for a student's skills, so group by keywords in the label.
   First match wins; anything unmatched lands in "Everything else". */
export type SkillGroup = { id: string; name: string; icon: IconName; tint: string; bar: string };
export const SKILL_GROUPS: (SkillGroup & { test?: RegExp })[] = [
  { id: "db", name: "Databases", icon: "database", tint: "bg-sky-100 text-sky-800", bar: "bg-sky-500",
    test: /sql|database|query language|mongo|nosql|oracle|sqlite|redis/i },
  { id: "code", name: "Code", icon: "code", tint: "bg-brand-100 text-brand-800", bar: "bg-brand-500",
    test: /computer programming|javascript|typescript|\bcss\b|html|\bphp\b|objective-c|kotlin|swift|ruby|\bjava\b|python|c\+\+|c#|haskell|erlang|lisp|scala|\bgo\b|rust|perl|dart|react|node/i },
  { id: "ai", name: "Data and AI", icon: "brain", tint: "bg-sun-100 text-sun-700", bar: "bg-sun-400",
    test: /data|machine learning|\bml\b|neural|artificial intelligence|natural language|statistic|mining|analytic|decision support|information extraction|visuali/i },
  { id: "platform", name: "Platforms", icon: "layers", tint: "bg-leaf-100 text-leaf-700", bar: "bg-leaf-500",
    test: /android|\bios\b|linux|windows|cloud|aws|azure|docker|kubernetes|\bgit\b|jenkins|configuration management|devops|operating system|mobile/i },
  { id: "eng", name: "Engineering", icon: "shield", tint: "bg-hib-100 text-hib-700", bar: "bg-hib-500",
    test: /security|testing|software|system|design|architecture|algorithm|computer science|simulation|hardware|network|information structure|requirement/i },
  { id: "other", name: "Other", icon: "grid", tint: "bg-ink/8 text-ink/70", bar: "bg-ink/40" },
];
export const groupOf = (label: string) => SKILL_GROUPS.find((g) => !g.test || g.test.test(label))!;

/* ---------------------------------------------------------------- preferences
   Comfort settings are device-only. Avatar is a localStorage first-paint cache; /profile is authoritative. */
export type Prefs = { celebrations: boolean; checklist: boolean; avatar: AvatarColour };
export type AvatarColour = "sun" | "brand" | "hib" | "leaf" | "sky";
export const AVATAR: Record<AvatarColour, string> = {
  sun: "bg-sun-400 text-ink", brand: "bg-brand-600 text-white", hib: "bg-hib-500 text-white", leaf: "bg-leaf-500 text-white", sky: "bg-sky-500 text-white",
};
const PREFS_KEY = "skillpath_prefs";
const DEFAULT_PREFS: Prefs = { celebrations: true, checklist: true, avatar: "sun" };
function readPrefs(): Prefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") }; } catch { return DEFAULT_PREFS; }
}
export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  useEffect(() => {
    const sync = () => setPrefs(readPrefs());
    window.addEventListener("skillpath-prefs", sync);
    return () => window.removeEventListener("skillpath-prefs", sync);
  }, []);
  const update = useCallback((patch: Partial<Prefs>) => {
    const next = { ...readPrefs(), ...patch };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* storage blocked: keep it for this visit */ }
    setPrefs(next);
    window.dispatchEvent(new Event("skillpath-prefs"));
  }, []);
  return [prefs, update];
}

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 text-sm ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-ink/20 transition peer-checked:bg-brand-600 peer-focus-visible:ring-4 peer-focus-visible:ring-brand-100" />
        <span className="absolute top-1 left-1 h-4 w-4 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
      <span>{label}</span>
    </label>
  );
}

/** The http(s) URL to link to, or null. Stored links (student evidence, imported sources) may hold any scheme:
 * only web addresses become clickable, so data:, file:, intent: or our own deep links are never followed. */
export function safeHref(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const raw = url.trim();
  if (!raw || /[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname ? u.href : null;
  } catch { return null; }
}

/** "github.com" for a valid http(s) URL, else null. */
export function linkHost(url: unknown): string | null {
  const href = safeHref(url);
  return href ? new URL(href).hostname.replace(/^www\./, "") : null;
}

/** An outside link that shows where it goes; invalid values are shown as plain text with an "invalid link" tag. */
export function ExternalLink({ url, children, className = "text-brand-600 underline" }: { url: unknown; children: ReactNode; className?: string }) {
  const href = safeHref(url), host = linkHost(url);
  if (!href) {
    const raw = typeof url === "string" ? url.trim() : "";
    return raw ? <span className="break-all">{raw} <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">invalid link</span></span> : <>{children}</>;
  }
  return <><a className={className} href={href} target="_blank" rel="noopener noreferrer" title={href}>{children}</a> <span className="text-xs text-ink/55">· {host}</span></>;
}
