import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Icon, LoadError, PageHeader, Spinner, useToast } from "../ui";

type Role = "student" | "cgu" | "researcher" | "it_admin";
type User = { id: number; email: string; full_name: string | null; role: Role; active: boolean; department: string | null; is_demo: boolean; created_at: string | null };
type Department = { id: number; name: string; faculty: string; members: number };
type Overview = { users: number; active: number; by_role: Record<Role, number>; new_this_week: number; demo_users: number; departments: number; listings: number };
type AuditRow = { id: number; action: string; target: string | null; detail: string | null; actor: string; created_at: string | null };
type Section = "overview" | "users" | "departments" | "activity";

const ROLE_LABEL: Record<Role, string> = { student: "Student", cgu: "CGU staff", researcher: "Researcher", it_admin: "IT admin" };
const SECTIONS: { id: Section; label: string; icon: "grid" | "user" | "layers" | "shield" }[] = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "users", label: "Users", icon: "user" },
  { id: "departments", label: "Departments", icon: "layers" },
  { id: "activity", label: "Activity log", icon: "shield" },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

/** IT Administration: accounts, roles and departments. IT admins cannot approve career content. */
export default function Admin({ meId }: { meId: number }) {
  const [section, setSection] = useState<Section>("overview");
  return (
    <div className="space-y-5">
      <PageHeader title="IT admin" subtitle="Manage accounts, roles and departments. Career content is reviewed by the CGU." />
      <div role="tablist" aria-label="IT admin sections" className="flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" aria-selected={section === s.id} onClick={() => setSection(s.id)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${section === s.id ? "bg-ink text-white" : "bg-white text-ink/65 ring-1 ring-ink/10"}`}>
            <Icon name={s.icon} className="h-4 w-4" />{s.label}
          </button>
        ))}
      </div>
      {section === "overview" && <OverviewSection onOpen={setSection} />}
      {section === "users" && <UsersSection meId={meId} />}
      {section === "departments" && <DepartmentsSection />}
      {section === "activity" && <ActivitySection />}
    </div>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = () => {
    setLoading(true);
    return api<T>(path).then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { void reload(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload };
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4">
      <p className="text-xs font-semibold text-ink/55">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink/50">{hint}</p>}
    </div>
  );
}

function OverviewSection({ onOpen }: { onOpen: (s: Section) => void }) {
  const { data, error, loading, reload } = useLoad<Overview>("/it-admin/overview");
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <div className="card flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</div>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts" value={data.users} hint={`${data.active} active`} />
        <Stat label="Students" value={data.by_role.student} hint={`${data.new_this_week} joined this week`} />
        <Stat label="CGU staff" value={data.by_role.cgu} hint="Review career content" />
        <Stat label="IT admins" value={data.by_role.it_admin} hint={`${data.by_role.researcher ?? 0} researcher${data.by_role.researcher === 1 ? "" : "s"}`} />
        <Stat label="Departments" value={data.departments} />
        <Stat label="Peer listings" value={data.listings} />
        <Stat label="Deactivated" value={data.users - data.active} />
        <Stat label="Demo accounts" value={data.demo_users} hint={data.demo_users ? "Remove before the real launch" : "None loaded"} />
      </div>
      {data.by_role.cgu < 2 && (
        <p className="rounded-2xl bg-sun-50 p-4 text-sm text-sun-700" role="note">
          <b>Add at least two CGU staff.</b> Nobody can approve their own submission, so a single CGU account can't publish anything it adds.{" "}
          <button className="font-semibold underline" onClick={() => onOpen("users")}>Open users</button>
        </p>
      )}
      {loading && <p className="text-xs text-ink/50">Refreshing…</p>}
    </div>
  );
}

function UsersSection({ meId }: { meId: number }) {
  const { data, error, reload } = useLoad<User[]>("/it-admin/users");
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "all">("all");
  const [busy, setBusy] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<{ user: User; role?: Role; active?: boolean } | null>(null);
  const shown = useMemo(() => (data ?? []).filter((u) =>
    (role === "all" || u.role === role) &&
    (!query.trim() || `${u.email} ${u.full_name ?? ""} ${u.department ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))), [data, role, query]);

  const apply = async () => {
    if (!confirming) return;
    const { user, role: newRole, active } = confirming;
    setConfirming(null); setBusy(user.id);
    try {
      if (newRole) await api(`/it-admin/users/${user.id}/role`, { method: "POST", json: { role: newRole } });
      else await api(`/it-admin/users/${user.id}/active?active=${active}`, { method: "POST" });
      toast(newRole ? `${user.email} is now ${ROLE_LABEL[newRole]}` : active ? `${user.email} reactivated` : `${user.email} deactivated`);
      await reload();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(null); }
  };

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[14rem] flex-1 text-sm font-medium">Search
          <input className="input mt-1" placeholder="E-mail, name or department" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="text-sm font-medium">Role
          <select className="input mt-1" value={role} onChange={(e) => setRole(e.target.value as Role | "all")}>
            <option value="all">All roles</option>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-ink/55">
        New people get an account the first time they sign in with their university e-mail. Sign-in as a new staff member, then give them a role here.
      </p>
      {!data ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading users…</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[42rem] text-left text-sm">
            <thead className="text-xs text-ink/55"><tr><th className="py-2">Person</th><th>Department</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id} className="border-t border-ink/8 align-top">
                  <td className="py-3 pr-3">
                    <p className="font-semibold">{u.full_name || "—"} {u.id === meId && <span className="ml-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">You</span>} {u.is_demo && <span className="ml-1 rounded-full bg-sun-100 px-2 py-0.5 text-xs text-sun-700">Demo</span>}</p>
                    <p className="text-xs text-ink/55">{u.email}</p>
                  </td>
                  <td className="py-3 pr-3 text-xs">{u.department ?? "—"}</td>
                  <td className="py-3 pr-3">
                    <select aria-label={`Role for ${u.email}`} className="input py-1.5" value={u.role} disabled={busy === u.id || u.id === meId}
                      onChange={(e) => setConfirming({ user: u, role: e.target.value as Role })}>
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  </td>
                  <td className="py-3 pr-3">
                    <button className={u.active ? "btn-ghost" : "btn-soft"} disabled={busy === u.id || u.id === meId}
                      onClick={() => setConfirming({ user: u, active: !u.active })}>
                      {busy === u.id && <Spinner />}{u.active ? "Deactivate" : "Reactivate"}
                    </button>
                    {!u.active && <p className="mt-1 text-xs text-hib-700">Can't sign in</p>}
                  </td>
                  <td className="py-3 text-xs text-ink/55">{u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="py-6 text-center text-sm text-ink/55">No accounts match.</p>}
        </div>
      )}
      {confirming && (
        <div role="dialog" aria-modal="true" aria-label="Confirm account change" className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4">
          <div className="card max-w-md space-y-3">
            <h2 className="h1">Confirm change</h2>
            <p className="text-sm">
              {confirming.role
                ? <>Make <b>{confirming.user.email}</b> a <b>{ROLE_LABEL[confirming.role]}</b>? {confirming.role === "cgu" ? "They will be able to publish career content and moderate peer sessions." : confirming.role === "it_admin" ? "They will be able to manage every account." : confirming.role === "researcher" ? "They will see pseudonymous research samples (no names) and can annotate and export them." : "They will lose staff access."}</>
                : confirming.active ? <>Let <b>{confirming.user.email}</b> sign in again?</>
                : <>Deactivate <b>{confirming.user.email}</b>? They are signed out at once and can't sign in until reactivated. Their data is kept.</>}
            </p>
            <div className="flex gap-2"><button className="btn" onClick={() => void apply()}>Confirm</button><button className="btn-ghost" onClick={() => setConfirming(null)}>Cancel</button></div>
          </div>
        </div>
      )}
    </section>
  );
}

function DepartmentsSection() {
  const { data, error, reload } = useLoad<Department[]>("/it-admin/departments");
  const toast = useToast();
  const [name, setName] = useState("");
  const [faculty, setFaculty] = useState("Faculty of Computing");
  const [editing, setEditing] = useState<{ id: number; name: string; faculty: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); await reload(); return true; }
    catch (e) { toast((e as Error).message, "error"); return false; }
    finally { setBusy(false); }
  };
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <section className="card">
        <h2 className="h1 mb-3">Departments</h2>
        {!data ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p> : data.length === 0 ? <p className="text-sm text-ink/55">No departments yet.</p> : (
          <ul className="divide-y divide-ink/8">
            {data.map((d) => (
              <li key={d.id} className="py-3 text-sm">
                {editing?.id === d.id ? (
                  <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/it-admin/departments/${d.id}`, { method: "PATCH", json: { name: editing.name.trim(), faculty: editing.faculty.trim() } }), "Department updated").then((ok) => ok && setEditing(null)); }}>
                    <input aria-label="Department name" className="input min-w-[12rem] flex-1" value={editing.name} maxLength={200} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                    <input aria-label="Faculty" className="input min-w-[10rem] flex-1" value={editing.faculty} maxLength={200} onChange={(e) => setEditing({ ...editing, faculty: e.target.value })} />
                    <button className="btn" disabled={busy || !editing.name.trim() || !editing.faculty.trim()}>Save</button>
                    <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><p className="font-semibold">{d.name}</p><p className="text-xs text-ink/55">{d.faculty} · {d.members} {d.members === 1 ? "person" : "people"}</p></div>
                    <div className="flex gap-2">
                      <button className="btn-ghost" onClick={() => setEditing({ id: d.id, name: d.name, faculty: d.faculty })}>Rename</button>
                      <button className="btn-ghost text-hib-700" disabled={busy || d.members > 0} title={d.members > 0 ? "Only empty departments can be deleted" : undefined}
                        onClick={() => { if (window.confirm(`Delete ${d.name}?`)) void run(() => api(`/it-admin/departments/${d.id}`, { method: "DELETE" }), "Department deleted"); }}>Delete</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card h-fit">
        <h2 className="h1 mb-3">Add a department</h2>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/it-admin/departments?name=${encodeURIComponent(name.trim())}&faculty=${encodeURIComponent(faculty.trim())}`, { method: "POST" }), "Department added").then((ok) => ok && setName("")); }}>
          <label className="block text-sm font-medium">Name<input className="input mt-1" required maxLength={200} placeholder="Department of …" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block text-sm font-medium">Faculty<input className="input mt-1" required maxLength={200} value={faculty} onChange={(e) => setFaculty(e.target.value)} /></label>
          <button className="btn w-full" disabled={busy || !name.trim() || !faculty.trim()}>{busy && <Spinner />}<Icon name="plus" className="h-4 w-4" /> Add</button>
          <p className="text-xs text-ink/55">Students choose their department in Settings.</p>
        </form>
      </section>
    </div>
  );
}

const ACTION_FILTERS = [
  { value: "", label: "Everything" },
  { value: "account.", label: "Accounts" },
  { value: "department.", label: "Departments" },
  { value: "review.", label: "CGU reviews" },
  { value: "moderation.", label: "Moderation" },
  { value: "suggest.", label: "Student suggestions" },
];

function ActivitySection() {
  const [filter, setFilter] = useState("");
  const { data, error, reload } = useLoad<AuditRow[]>(`/it-admin/audit?limit=200${filter ? `&action=${encodeURIComponent(filter)}` : ""}`);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="h1">Activity log</h2>
        <select aria-label="Filter activity" className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {ACTION_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
        </select>
      </div>
      {!data ? <p className="flex items-center gap-2 text-sm text-ink/60"><Spinner /> Loading…</p> : data.length === 0 ? <p className="text-sm text-ink/55">Nothing recorded yet.</p> : (
        <ul className="divide-y divide-ink/8 text-sm">
          {data.map((row) => (
            <li key={row.id} className="py-2.5">
              <p><b>{row.action}</b>{row.target && <span className="text-ink/55"> · #{row.target}</span>}{row.detail && <span> · {row.detail}</span>}</p>
              <p className="text-xs text-ink/55">{row.actor} · {when(row.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
