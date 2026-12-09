import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, getToken, setToken } from "./api";
import { AVATAR, AvatarColour, Icon, Logo, ToastProvider, usePrefs } from "./ui";
import Login from "./pages/Login";
import Profile from "./pages/Profile";
import Careers from "./pages/Careers";
import Roadmap from "./pages/Roadmap";
import Marketplace from "./pages/Marketplace";
import Review from "./pages/Review";
import Settings from "./pages/Settings";

type Me = { id: number; email: string; full_name: string | null; role: "student" | "cgu" | "it_admin" };

const NAV = [
  { to: "/profile", label: "My skills", icon: "skills" },
  { to: "/careers", label: "Careers", icon: "careers" },
  { to: "/roadmap", label: "Roadmap", icon: "roadmap" },
  { to: "/marketplace", label: "Peer sessions", icon: "peers" },
] as const;

export default function App() {
  const [, setPrefs] = usePrefs();
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const [demo, setDemo] = useState(false);
  useEffect(() => { api<{ demo_data_loaded: boolean }>("/demo-status").then((d) => setDemo(d.demo_data_loaded)).catch(() => {}); }, []);

  const load = () =>
    api<Me>("/auth/me").then(async (account) => {
      setMe(account);
      try {
        const profile = await api<{ avatar_colour: AvatarColour | null }>("/profile");
        setPrefs({ avatar: profile.avatar_colour ?? "sun" });
      } catch { /* Keep the local first-paint cache if profile loading fails. */ }
    }).catch(() => setMe(null)).finally(() => setChecked(true));
  useEffect(() => { getToken() ? load() : setChecked(true); }, []);

  if (!checked) return null;
  if (!me) return <ToastProvider><Login onSignedIn={load} /></ToastProvider>;

  const nav = me.role === "cgu" ? [...NAV, { to: "/review", label: "CGU review", icon: "review" } as const] : NAV;
  const signOut = () => { setToken(null); setMe(null); };

  return (
    <ToastProvider>
      <header className="sticky top-0 z-30 border-b border-ink/8 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <NavLink to="/profile" className="flex items-center gap-2.5">
            <Logo />
            <span className="display text-lg">SkillPath <span className="text-brand-600">LK</span></span>
          </NavLink>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) =>
                `flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${isActive
                  ? "bg-ink text-white" : "text-ink/60 hover:bg-paper hover:text-ink"}`}>
                <Icon name={n.icon} className="h-4 w-4" />{n.label}
              </NavLink>
            ))}
          </nav>
          <UserMenu me={me} onSignOut={signOut} />
        </div>
        {demo && (
          <div className="border-t border-sun-200 bg-sun-50">
            <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-1.5 text-xs text-sun-700">
              <Icon name="flag" className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">Demo data is loaded. Anything marked demo (students, salaries, prerequisites, listings) is synthetic, not research results.</span>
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
          {me.role === "cgu" && <Route path="/review" element={<Review />} />}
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
