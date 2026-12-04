import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, getToken, setToken } from "./api";
import Login from "./pages/Login";
import Profile from "./pages/Profile";
import Careers from "./pages/Careers";
import Roadmap from "./pages/Roadmap";
import Marketplace from "./pages/Marketplace";
import Review from "./pages/Review";

type Me = { id: number; email: string; full_name: string | null; role: "student" | "cgu" | "it_admin" };

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [checked, setChecked] = useState(false);
  const [demo, setDemo] = useState(false);
  useEffect(() => { api<{ demo_data_loaded: boolean }>("/demo-status").then((d) => setDemo(d.demo_data_loaded)).catch(() => {}); }, []);

  const load = () =>
    api<Me>("/auth/me").then(setMe).catch(() => setMe(null)).finally(() => setChecked(true));
  useEffect(() => { getToken() ? load() : setChecked(true); }, []);

  if (!checked) return null;
  if (!me) return <Login onSignedIn={load} />;

  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm ${isActive ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      {demo && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <strong>Demo data loaded.</strong> Students, salaries, prerequisites and listings marked "demo" are synthetic
          and are not research results.
        </div>
      )}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-lg font-semibold text-indigo-700">SkillPath LK</div>
        <nav className="flex flex-wrap gap-1">
          <NavLink to="/profile" className={link}>My skills</NavLink>
          <NavLink to="/careers" className={link}>Careers</NavLink>
          <NavLink to="/roadmap" className={link}>Roadmap</NavLink>
          <NavLink to="/marketplace" className={link}>Peer sessions</NavLink>
          {me.role === "cgu" && <NavLink to="/review" className={link}>CGU review</NavLink>}
        </nav>
        <button className="btn-ghost" onClick={() => { setToken(null); setMe(null); }}>
          Sign out ({me.email})
        </button>
      </header>
      <Routes>
        <Route path="/profile" element={<Profile />} />
        <Route path="/careers" element={<Careers />} />
        <Route path="/roadmap" element={<Roadmap />} />
        <Route path="/marketplace" element={<Marketplace />} />
        {me.role === "cgu" && <Route path="/review" element={<Review />} />}
        <Route path="*" element={<Navigate to="/profile" replace />} />
      </Routes>
    </div>
  );
}
