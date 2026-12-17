import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, ApiError, getToken, onUnauthorized, setToken } from "./api";
import { AVATAR, AvatarColour, AppSplash, Icon, Logo, Spinner, ToastProvider, usePrefs } from "./ui";
import Login from "./pages/Login";
import Profile from "./pages/Profile";
import Careers from "./pages/Careers";
import Roadmap from "./pages/Roadmap";
import Marketplace from "./pages/Marketplace";
import Settings from "./pages/Settings";
// Staff-only pages load on demand, so students never download them.
const CguPanel = lazy(() => import("./pages/CguPanel"));
const Admin = lazy(() => import("./pages/Admin"));
const Research = lazy(() => import("./pages/Research"));

type Me = { id: number; email: string; full_name: string | null; role: "student" | "cgu" | "researcher" | "it_admin" };

const NAV = [
  { to: "/profile", label: "My skills", icon: "skills" },
  { to: "/careers", label: "Careers", icon: "careers" },
  { to: "/roadmap", label: "Roadmap", icon: "roadmap" },
  { to: "/marketplace", label: "Peer sessions", icon: "peers" },
] as const;

export default function App() {
  const [, setPrefs] = usePrefs();
  const location = useLocation();
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const [startupError, setStartupError] = useState(false);
  const [startupSlow, setStartupSlow] = useState(false);
  const [demo, setDemo] = useState(false);
  const [demoNoticeHidden, setDemoNoticeHidden] = useState(() => {
    try { return window.sessionStorage.getItem("skillpath_demo_notice_hidden") === "1"; }
    catch { return false; }
  });
  const demoPillRef = useRef<HTMLButtonElement>(null);
  const demoCloseRef = useRef<HTMLButtonElement>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [returnTo, setReturnTo] = useState("/profile");
  const startupCheck = useRef(false);
  useEffect(() => { api<{ demo_data_loaded: boolean }>("/demo-status").then((d) => setDemo(d.demo_data_loaded)).catch(() => {}); }, []);
  useEffect(() => {
    if (!demo) return;
    (demoNoticeHidden ? demoPillRef : demoCloseRef).current?.focus();
  }, [demo, demoNoticeHidden]);

  const setDemoNoticeCollapsed = (collapsed: boolean) => {
    setDemoNoticeHidden(collapsed);
    try {
      if (collapsed) window.sessionStorage.setItem("skillpath_demo_notice_hidden", "1");
      else window.sessionStorage.removeItem("skillpath_demo_notice_hidden");
    } catch { /* Session storage may be unavailable in private or restricted contexts. */ }
  };

  const signOut = () => { setToken(null); setMe(null); };
  useEffect(() => onUnauthorized(() => {
    if (!startupCheck.current) return;
    const current = location.pathname + location.search;
    const knownRoutes = ["/profile", "/careers", "/roadmap", "/marketplace", "/settings", "/review", "/admin"];
    setReturnTo(knownRoutes.includes(location.pathname) ? current : "/profile");
    signOut();
    setSessionExpired(true);
  }), [location.pathname, location.search]);

  const load = async () => {
    setStartupError(false);
    setChecked(false);
    try {
      const account = await api<Me>("/auth/me");
      setMe(account);
      setChecked(true);
      void api<{ avatar_colour: AvatarColour | null }>("/profile")
        .then((profile) => setPrefs({ avatar: profile.avatar_colour ?? "sun" }))
        .catch(() => { /* Keep the local first-paint cache if profile loading fails. */ });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setMe(null);
        setStartupError(false);
      } else {
        setStartupError(true);
      }
      throw error;
    } finally {
      setChecked(true);
    }
  };
  useEffect(() => {
    if (getToken()) {
      startupCheck.current = false;
      void load().catch(() => {}).finally(() => { startupCheck.current = true; });
    } else { startupCheck.current = true; setChecked(true); }
  }, []);
  useEffect(() => {
    if (checked || startupError) { setStartupSlow(false); return; }
    const timer = window.setTimeout(() => setStartupSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [checked, startupError]);

  if (!checked) return <AppSplash slow={startupSlow} onRetry={() => { void load().catch(() => {}); }} />;
  if (startupError) return <AppSplash error onRetry={() => { void load().catch(() => {}); }} />;
  if (!me) return <ToastProvider><Login onSignedIn={load} sessionExpired={sessionExpired} returnTo={returnTo} /></ToastProvider>;

  const nav = me.role === "cgu" ? [...NAV, { to: "/review", label: "CGU panel", icon: "review" } as const]
    : me.role === "it_admin" ? [...NAV, { to: "/admin", label: "IT admin", icon: "shield" } as const]
    : me.role === "researcher" ? [...NAV, { to: "/research", label: "Research", icon: "database" } as const] : NAV;
  return (
    <ToastProvider>
      <header className="sticky top-0 z-30 border-b border-ink/8 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <NavLink to="/profile" className="flex min-w-0 items-center gap-2.5">
              <Logo />
              <span className="display whitespace-nowrap text-lg">SkillPath <span className="text-brand-600">LK</span></span>
            </NavLink>
            {demo && demoNoticeHidden && (
              <button ref={demoPillRef} type="button" onClick={() => setDemoNoticeCollapsed(false)}
                aria-expanded="false" aria-controls="demo-data-notice"
                className="shrink-0 rounded-full bg-sun-100 px-2 py-1 text-[11px] font-semibold text-sun-700">
                Demo
              </button>
            )}
          </div>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) =>
                `flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${isActive
                  ? "bg-ink text-white" : "text-ink/60 hover:bg-paper hover:text-ink"}`}>
                <Icon name={n.icon} className="h-4 w-4" />{n.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2"><PeerNotifications /><UserMenu me={me} onSignOut={signOut} /></div>
        </div>
        {demo && (
          <div id="demo-data-notice" hidden={demoNoticeHidden} role="note" aria-label="Demo data notice" className="border-t border-sun-200 bg-sun-50">
            <div className="mx-auto flex min-h-7 max-w-6xl items-center gap-2 px-4 py-1 text-[11px] text-sun-700 sm:gap-3 sm:py-1.5 sm:text-xs">
              <Icon name="flag" className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 whitespace-nowrap sm:whitespace-normal">
                <span className="sm:hidden">Demo data loaded: anything marked demo is synthetic.</span>
                <span className="hidden sm:inline">Demo data is loaded. Anything marked demo (students, salaries, prerequisites, listings) is synthetic, not research results.</span>
              </span>
              <button ref={demoCloseRef} type="button" onClick={() => setDemoNoticeCollapsed(true)} aria-label="Hide demo notice"
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-sun-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sun-700">
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </header>

      <Page>
        <Routes>
          <Route path="/profile" element={<Profile />} />
          <Route path="/careers" element={<Careers />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="/marketplace" element={<Marketplace />} />
          <Route path="/settings" element={<Settings me={me} onAccountChanged={load} onSignOut={signOut} />} />
          {me.role === "cgu" && <Route path="/review" element={<Suspense fallback={<StaffLoading />}><CguPanel /></Suspense>} />}
          {me.role === "researcher" && <Route path="/research" element={<Suspense fallback={<StaffLoading />}><Research /></Suspense>} />}
          {me.role === "it_admin" && <Route path="/admin" element={<Suspense fallback={<StaffLoading />}><Admin meId={me.id} /></Suspense>} />}
          <Route path="*" element={<Navigate to="/profile" replace />} />
        </Routes>
      </Page>

      {/* Phone navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/8 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Main">
        <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${nav.length}, 1fr)` }}>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${isActive ? "text-brand-600" : "text-ink/50"}`}>
              <Icon name={n.icon} className="h-5 w-5" />{n.label.replace("Peer sessions", "Peers")}
            </NavLink>
          ))}
        </div>
      </nav>
    </ToastProvider>
  );
}

type PeerNotification = { id: number; kind: string; request_id: number | null; listing_title: string | null; actor_name: string; created_at: string; read: boolean };
function PeerNotifications() {
  const [items, setItems] = useState<PeerNotification[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const load = () => api<PeerNotification[]>("/marketplace/notifications").then(setItems).catch(() => {});
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 15000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const unread = items.filter((item) => !item.read).length;
  const label = (item: PeerNotification) => item.kind === "request" ? `${item.actor_name} requested a peer session` : item.kind === "message" ? `${item.actor_name} sent a message` : `${item.actor_name} ${item.kind.replace("status_", "updated the session to ")}`;
  return <div ref={ref} className="relative">
    <button type="button" onClick={() => { const next = !open; setOpen(next); if (next && unread) { void api("/marketplace/notifications/read", { method: "POST" }).then(() => { setItems((rows) => rows.map((row) => ({ ...row, read: true }))); }); } }} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} className="relative grid h-10 w-10 place-items-center rounded-full border border-ink/10 hover:bg-paper">
      <Icon name="bell" className="h-5 w-5" />{unread > 0 && <span aria-live="polite" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white bg-red-600 px-1 text-[10px] font-bold leading-none text-white">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-ink/10 bg-white p-2 shadow-xl">
      <div className="px-3 py-2 text-sm font-semibold">Peer notifications</div>
      {items.length === 0 ? <p className="px-3 py-4 text-sm text-ink/55">No peer activity yet.</p> : <div className="max-h-80 overflow-auto">{items.map((item) => <NavLink key={item.id} to="/marketplace" onClick={() => setOpen(false)} className={`block rounded-xl px-3 py-2.5 text-sm hover:bg-paper ${item.read ? "text-ink/65" : "bg-brand-50 font-semibold"}`}>
        {label(item)}{item.listing_title && <span className="mt-0.5 block truncate text-xs font-normal text-ink/50">{item.listing_title}</span>}
      </NavLink>)}</div>}
    </div>}
  </div>;
}

function StaffLoading() {
  return <div role="status" className="card flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</div>;
}

function Page({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <main key={pathname} className="mx-auto max-w-6xl animate-page px-4 pt-8 pb-28 md:pb-16">{children}</main>;
}

function UserMenu({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [prefs] = usePrefs();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const name = me.full_name || me.email.split("@")[0];
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Account"
              className="flex items-center gap-2 rounded-full border border-ink/10 py-1 pl-1 pr-3 text-sm font-semibold transition hover:border-ink/25">
        <span className={`grid h-8 w-8 place-items-center rounded-full font-display text-sm ${AVATAR[prefs.avatar]}`}>{name[0]?.toUpperCase()}</span>
        <span className="hidden max-w-[10rem] truncate sm:block">{name}</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 animate-pop rounded-2xl border border-ink/10 bg-white p-2 shadow-xl">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-semibold">{me.email}</p>
            <p className="text-xs capitalize text-ink/50">{me.role === "cgu" ? "Career Guidance Unit" : me.role.replace("_", " ")}</p>
          </div>
          <NavLink to="/settings" onClick={() => setOpen(false)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium hover:bg-paper">
            <Icon name="gear" className="h-4 w-4" /> Settings
          </NavLink>
          <button onClick={onSignOut} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-hib-700 hover:bg-hib-50">
            <Icon name="logout" className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
