import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, Career } from "../api";
import { cleanGithubUser, isValidGithubUser } from "../githubUser";
import { AVATAR, AvatarColour, Icon, LoadError, PageHeader, Spinner, Switch, usePrefs, useToast } from "../ui";

type Profile = { email: string; full_name: string | null; github_username: string | null; target_occupation_uri: string | null;
  postal_code: string | null; postal_area_label: string | null; research_consent: boolean; research_consent_at: string | null; research_consent_version: string | null; research_samples?: number;
  avatar_colour: AvatarColour | null; department: string | null; faculty: string | null; department_id: number | null;
  skills: { skill_uri: string; label: string; source: string }[] };

const SECTIONS = [
  { id: "profile", label: "Profile", icon: "user" },
  { id: "privacy", label: "Privacy and data", icon: "shield" },
  { id: "preferences", label: "Preferences", icon: "spark" },
  { id: "account", label: "Account", icon: "logout" },
] as const;

export default function SettingsPage({ me, onAccountChanged, onSignOut }: {
  me: { email: string; role: string }; onAccountChanged: () => void; onSignOut: () => void;
}) {
  const [p, setP] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [careers, setCareers] = useState<Career[]>([]);
  const [publicConfig, setPublicConfig] = useState<{ research_info_url: string | null; research_consent_version: string; research_collection?: boolean } | null>(null);
  const toast = useToast();
  const load = () => {
    setLoadError("");
    if (!p) setLoading(true);
    return api<Profile>("/profile").then(setP).catch((e: unknown) => {
      if (p) toast((e as Error).message, "error"); else setLoadError((e as Error).message);
    }).finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    api<Career[]>("/careers").then(setCareers).catch(() => {});
    api<{ research_info_url: string | null; research_consent_version: string; research_collection?: boolean }>("/config").then(setPublicConfig).catch(() => {});
  }, []);

  const { hash } = useLocation();
  useEffect(() => {   // arriving from a link such as /settings#privacy
    if (p && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [!!p, hash]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p && loading) return <div className="h-96 animate-pulse rounded-3xl bg-ink/5" />;
  if (!p) return <LoadError message={loadError} onRetry={() => void load()} retrying={loading} />;

  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, your privacy, and how SkillPath behaves for you." />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-ink/8 lg:sticky lg:top-24 lg:flex-col" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className="flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-ink/70 transition hover:bg-paper hover:text-ink">
              <Icon name={s.icon} className="h-4 w-4" />{s.label}
            </a>
          ))}
        </nav>

        <div className="min-w-0 space-y-6">
          <ProfileSection p={p} me={me} careers={careers} onSaved={() => { load(); onAccountChanged(); }} />
          <PrivacySection p={p} config={publicConfig} onSaved={load} />
          <PreferencesSection />
          <Section id="account" title="Account" icon="logout" intro="Manage your SkillPath account.">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper p-4">
              <div>
                <p className="font-semibold">{me.email}</p>
                <p className="text-xs text-ink/55">Signed in with a one-time code, so there is no password to change.</p>
              </div>
              <button className="btn-ghost text-hib-700 hover:border-hib-400" onClick={onSignOut}><Icon name="logout" className="h-4 w-4" /> Sign out</button>
            </div>
            {me.role === "student" && <DeleteAccountCard onDeleted={onSignOut} />}
          </Section>
        </div>
      </div>
    </>
  );
}

function Section({ id, title, icon, intro, children }: { id: string; title: string; icon: Parameters<typeof Icon>[0]["name"]; intro: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-24 space-y-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={icon} className="h-5 w-5" /></span>
        <div>
          <h2 className="h1">{title}</h2>
          <p className="muted mt-0.5">{intro}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function SaveBar({ changed, busy, invalid, onDiscard }: { changed: boolean; busy: boolean; invalid?: boolean; onDiscard: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-ink/8 pt-4">
      <button className="btn" disabled={!changed || busy || invalid}>{busy && <Spinner />} Save changes</button>
      <button type="button" className="btn-ghost" disabled={!changed || busy} onClick={onDiscard}>Discard</button>
      <span className="text-xs text-ink/45">{changed ? "You have unsaved changes." : "Everything is saved."}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- profile */

function ProfileSection({ p, me, careers, onSaved }: { p: Profile; me: { email: string; role: string }; careers: Career[]; onSaved: () => void }) {
  const toast = useToast();
  const [prefs, setPrefs] = usePrefs();
  const initial = { full_name: p.full_name ?? "", github_username: p.github_username ?? "", target_occupation_uri: p.target_occupation_uri ?? "",
    department_id: p.department_id == null ? "" : String(p.department_id) };
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [departments, setDepartments] = useState<{ id: number; name: string; faculty: string }[]>([]);
  useEffect(() => { api<{ id: number; name: string; faculty: string }[]>("/profile/departments").then(setDepartments).catch(() => {}); }, []);
  useEffect(() => setF(initial), [p]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = f.full_name.trim();
  const gh = cleanGithubUser(f.github_username);
  const ghInvalid = gh !== "" && !isValidGithubUser(gh);
  const changed = name !== initial.full_name.trim() || gh !== initial.github_username || f.target_occupation_uri !== initial.target_occupation_uri
    || f.department_id !== initial.department_id;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/profile", { method: "PATCH", json: { full_name: name || null, github_username: gh || null, target_occupation_uri: f.target_occupation_uri || null,
        department_id: f.department_id ? Number(f.department_id) : null } });
      toast("Profile saved");
      onSaved();
    } catch (err) { toast((err as Error).message, "error"); }
    finally { setBusy(false); }
  }

  const shown = name.split(/\s+/)[0] || "A SkillPath student";
  async function changeAvatar(colour: AvatarColour) {
    const previous = prefs.avatar;
    setPrefs({ avatar: colour });
    try {
      await api("/profile", { method: "PATCH", json: { avatar_colour: colour } });
      toast("Avatar colour saved");
    } catch (err) {
      setPrefs({ avatar: previous });
      toast((err as Error).message, "error");
    }
  }
  return (
    <Section id="profile" title="Profile" icon="user" intro="This is how you appear in SkillPath. Other students see your first name, faculty and avatar colour on peer sessions. Never your e-mail.">
      <form onSubmit={save} className="space-y-5">
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-paper p-4">
          <span className={`grid h-16 w-16 place-items-center rounded-full font-display text-2xl font-bold ${AVATAR[prefs.avatar]}`}>{shown[0]?.toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-bold">{shown}</p>
            <p className="text-sm text-ink/55">{me.email}</p>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink/55">Avatar colour</p>
            <div className="flex gap-1.5 pointer-coarse:gap-4" role="radiogroup" aria-label="Avatar colour">
              {(Object.keys(AVATAR) as AvatarColour[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={prefs.avatar === c} aria-label={c}
                        onClick={() => void changeAvatar(c)}
                        className={`hit-44 h-7 w-7 rounded-full transition ${AVATAR[c]} ${prefs.avatar === c ? "ring-4 ring-ink/20" : "hover:scale-110"}`} />
              ))}
            </div>
          </div>
        </div>
        <p className="flex items-center gap-2 text-sm text-ink/55"><span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${AVATAR[prefs.avatar]}`}>{shown[0]?.toUpperCase()}</span>
          Preview: <span className="font-semibold text-ink">{shown}{p.faculty ? ` · ${p.faculty}` : ""}</span></p>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name" hint="Other students see the first word of this. Leave it empty to appear as 'A SkillPath student'.">
            <input className="input" maxLength={200} placeholder="e.g. Serini Perera" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          </Field>
          <Field label="University e-mail" hint="This is how you sign in, so it can't be changed here.">
            <input className="input" value={me.email} disabled />
          </Field>
          <Field label="GitHub username" hint={ghInvalid ? undefined : "Used when you scan your repositories for skills."} error={ghInvalid ? "That doesn't look like a GitHub username." : undefined}>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-ink/40">@</span>
              <input className="input pl-8" placeholder="your-username" value={f.github_username} aria-invalid={ghInvalid}
                     onChange={(e) => setF({ ...f, github_username: e.target.value })} />
            </div>
          </Field>
          <Field label="Goal career" hint="Careers and your roadmap open on this one first.">
            <select className="input" value={f.target_occupation_uri} onChange={(e) => setF({ ...f, target_occupation_uri: e.target.value })}>
              <option value="">No goal yet</option>
              {careers.map((c) => <option key={c.uri} value={c.uri}>{c.display_name}</option>)}
            </select>
          </Field>
          <Field label="Department" hint="Shown with your first name on peer sessions. Ask the IT Admin if yours is missing.">
            <select className="input" value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value })}>
              <option value="">Not set</option>
              {departments.map((d) => <option key={d.id} value={String(d.id)}>{d.name} ({d.faculty})</option>)}
            </select>
          </Field>
        </div>
        <SaveBar changed={changed} busy={busy} invalid={ghInvalid} onDiscard={() => setF(initial)} />
      </form>
    </Section>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <span className="mt-1.5 block">{children}</span>
      {error ? <span className="mt-1 block text-xs text-hib-700">{error}</span> : hint && <span className="mt-1 block text-xs font-normal text-ink/50">{hint}</span>}
    </label>
  );
}

/* ---------------------------------------------------------------- privacy */

function PrivacySection({ p, config, onSaved }: { p: Profile; config: { research_info_url: string | null; research_consent_version: string; research_collection?: boolean } | null; onSaved: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState(p.postal_code ?? "");
  const currentConsent = p.research_consent && (!config || p.research_consent_version === config.research_consent_version);
  const [agree, setAgree] = useState(currentConsent);
  const [postalError, setPostalError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => { setCode(p.postal_code ?? ""); setAgree(p.research_consent && (!config || p.research_consent_version === config.research_consent_version)); }, [p, config]);
  const clean = code.trim();
  const invalid = clean !== "" && !/^\d{5}$/.test(clean);
  const changed = (clean || null) !== p.postal_code || agree !== p.research_consent ||
    (agree && p.research_consent_version !== config?.research_consent_version);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/profile", { method: "PATCH", json: { postal_code: clean || null, research_consent: agree } });
      setPostalError("");
      toast("Privacy settings saved");
      onSaved();
    } catch (err) { const message = (err as Error).message; setPostalError(message); toast(message, "error"); }
    finally { setBusy(false); }
  }

  // Everything the app shows about you, gathered into one file you can keep.
  async function download() {
    if (exporting) return;
    setExporting(true);
    try {
      const exported = await api("/profile/export");
      const blob = new Blob([JSON.stringify(exported, null, 2)],
        { type: "application/json" });
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      const date = new Date();
      const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      a.href = url;
      a.download = `skillpath-my-data-${localDate}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast("Your data file is ready. Check your downloads.");
    } catch (err) {
      const message = err instanceof Error && err.message
        ? err.message
        : "We couldn't prepare your data file. Please try again.";
      toast(message, "error");
    } finally { setExporting(false); }
  }

  return (
    <Section id="privacy" title="Privacy and data" icon="shield" intro="You decide what SkillPath may use. Nothing here is shared with employers.">
      <form onSubmit={save} className="space-y-5">
        <Field label="Postal code" hint={invalid || postalError ? undefined : "Shows peer sessions near you. We use the postal area, never your live location. Leave empty to hide distances."}
               error={invalid ? "Sri Lankan postal codes have 5 digits." : postalError || undefined}>
          <input className="input max-w-[12rem]" inputMode="numeric" maxLength={5} placeholder="e.g. 10250" value={code} aria-invalid={invalid}
                 onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setPostalError(""); }} />
          {p.postal_area_label && <span className="mt-1 block text-xs font-normal text-ink/55">Saved place: {p.postal_area_label}</span>}
        </Field>
        <div className="rounded-2xl bg-paper p-4">
          <Switch checked={agree} onChange={(value) => setAgree(config?.research_info_url ? value : false)} disabled={!config?.research_info_url && !p.research_consent}
                  label={<><b>Research consent.</b> The text of what I import (GitHub READMEs, LinkedIn text, certificates) may be kept under a code number, with my name, e-mail and GitHub username removed, to test and improve skill detection for the final-year research at the University of Sri Jayewardenepura. You can withdraw at any time. {config?.research_info_url && <a className="font-semibold text-brand-700 underline" href={config.research_info_url} target="_blank" rel="noreferrer">Read the information sheet</a>}</>} />
          {!config?.research_info_url && <p className="mt-2 text-xs text-sun-700">The research information sheet isn't available yet, so consent can't be given.</p>}
          {agree && p.research_consent_at && <p className="mt-2 text-xs text-ink/50">You agreed on {new Date(p.research_consent_at).toLocaleDateString()} (information sheet {p.research_consent_version}).</p>}
          {p.research_consent && <p className="mt-2 text-xs text-ink/50">
            {config?.research_collection ? `Collection is on. ${p.research_samples ?? 0} of your imported document${p.research_samples === 1 ? " is" : "s are"} stored for the study.` : "Collection hasn't started yet (it starts after ethics approval), so nothing of yours is stored."}
            {(p.research_samples ?? 0) > 0 && " Withdrawing deletes them straight away."}
          </p>}
          {p.research_consent_version && p.research_consent_version !== config?.research_consent_version && config?.research_info_url && <p className="mt-2 rounded-lg bg-sun-50 p-2 text-xs text-sun-800">The information sheet has changed. Please read it and confirm again.</p>}
        </div>
        <SaveBar changed={changed} busy={busy} invalid={invalid} onDiscard={() => { setCode(p.postal_code ?? ""); setAgree(currentConsent); }} />
      </form>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-ink/8 p-4">
          <p className="font-semibold">Download my data</p>
          <p className="mt-1 text-sm text-ink/55">Everything SkillPath stores about you: profile, skills and where they were found, goal progress, listings, sessions with messages, and reports you've sent.</p>
          <button id="download-my-data" className="btn-soft mt-3" onClick={download} disabled={exporting}>{exporting ? <Spinner /> : <Icon name="download" className="h-4 w-4" />} Download</button>
        </div>
        <div className="rounded-2xl border border-ink/8 p-4">
          <p className="font-semibold">Remove skills</p>
          <p className="mt-1 text-sm text-ink/55">Delete any skill from <Link to="/profile" className="font-semibold text-brand-700 hover:underline">My skills</Link>. You can delete your whole account under Account below.</p>
        </div>
      </div>
    </Section>
  );
}

function DeleteAccountCard({ onDeleted }: { onDeleted: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await api("/profile/account", { method: "DELETE", json: { confirm } });
      toast("Your account has been deleted");
      onDeleted();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  }
  return <div className="rounded-2xl border border-hib-300 bg-hib-50/50 p-4">
    <p className="font-semibold text-hib-800">Delete my account</p>
    <p className="mt-1 text-sm text-ink/65">This permanently deletes your profile, skills, goal progress, listings and sessions. Messages you sent are removed from other students' chats. Any documents stored for the research study are deleted too. This can't be undone.</p>
    {!open ? <button className="btn mt-3 bg-hib-700 text-white hover:bg-hib-800" onClick={() => setOpen(true)}>Delete my account</button> : <div className="mt-3 space-y-3">
      <p className="text-sm">Download your data first from <a href="#privacy" className="font-semibold text-brand-700 underline" onClick={() => document.getElementById("download-my-data")?.scrollIntoView({ behavior: "smooth" })}>Privacy and data</a>.</p>
      <label className="block text-sm font-medium">Type DELETE to confirm<input className="input mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></label>
      <div className="flex gap-2"><button className="btn bg-hib-700 text-white hover:bg-hib-800" disabled={confirm !== "DELETE" || busy} onClick={() => void remove()}>{busy && <Spinner />} Permanently delete</button><button className="btn-ghost" disabled={busy} onClick={() => { setOpen(false); setConfirm(""); }}>Cancel</button></div>
    </div>}
  </div>;
}

/* ---------------------------------------------------------------- preferences */

function PreferencesSection() {
  const [prefs, setPrefs] = usePrefs();
  return (
    <Section id="preferences" title="Preferences" icon="spark" intro="Changes save automatically on this device.">
      <div className="space-y-4">
        <Switch checked={prefs.celebrations} onChange={(v) => setPrefs({ celebrations: v })}
                label={<><b>Celebrations.</b> Confetti when you finish a skill, reach a level or pick a goal.</>} />
        <Switch checked={prefs.checklist} onChange={(v) => setPrefs({ checklist: v })}
                label={<><b>First-week checklist.</b> Show the four getting-started steps on My skills.</>} />
      </div>
    </Section>
  );
}
