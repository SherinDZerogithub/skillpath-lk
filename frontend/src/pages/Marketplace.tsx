import { useEffect, useRef, useState } from "react";
import { api, qs, Skill } from "../api";
import { Icon, PageHeader, Spinner, initials, tileColour, useToast } from "../ui";

type Listing = { id: number; title: string; description: string; price_lkr: number; mode: string; skill_label: string;
  area_label: string | null; distance_km: number | null };
type Req = { id: number; listing_title: string; status: string; role: "tutor" | "learner"; note: string | null };
type Msg = { id: number; mine: boolean; body: string };

const PRICES = [["", "Any price"], ["0", "Free"], ["500", "Up to Rs. 500"], ["1000", "Up to Rs. 1,000"]] as const;
const DISTANCES = [["", "Anywhere"], ["5", "5 km"], ["20", "20 km"], ["50", "50 km"]] as const;
const MODE: Record<string, string> = { online: "Online", in_person: "In person", both: "Online or in person" };
const STATUS: Record<string, string> = {
  requested: "bg-sun-100 text-sun-700", accepted: "bg-brand-100 text-brand-800", completed: "bg-leaf-100 text-leaf-700",
  declined: "bg-hib-100 text-hib-700", cancelled: "bg-ink/8 text-ink/55",
};

export default function Marketplace() {
  const toast = useToast();
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [requests, setRequests] = useState<Req[]>([]);
  const [maxPrice, setMaxPrice] = useState("");
  const [km, setKm] = useState("");
  const [open, setOpen] = useState<Req | null>(null);
  const [offering, setOffering] = useState(false);
  const [reporting, setReporting] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<number | null>(null);

  const load = () => {
    api<Listing[]>("/marketplace/listings" + qs({ max_price_lkr: maxPrice, within_km: km })).then(setListings);
    api<Req[]>("/marketplace/requests").then((r) => { setRequests(r); setOpen((o) => (o ? r.find((x) => x.id === o.id) ?? null : o)); });
  };
  useEffect(load, [maxPrice, km]);

  const requestedTitles = new Set(requests.filter((r) => r.role === "learner" && ["requested", "accepted"].includes(r.status)).map((r) => r.listing_title));

  async function request(l: Listing) {
    setPending(l.id);
    try {
      await api(`/marketplace/listings/${l.id}/requests`, { method: "POST", json: {} });
      toast(`Requested "${l.title}". The tutor will reply in My sessions.`);
      load();
    } catch (e) { toast((e as Error).message, "error"); }
    finally { setPending(null); }
  }

  async function report(id: number) {
    if (!reason.trim()) return;
    try {
      await api("/marketplace/reports", { method: "POST", json: { listing_id: id, reason: reason.trim() } });
      toast("Report sent to the Career Guidance Unit", "info");
      setReporting(null); setReason("");
    } catch (e) { toast((e as Error).message, "error"); }
  }

  return (
    <>
      <PageHeader title="Peer sessions"
        subtitle="Learn a skill from another student who already knows it, or teach one you're good at."
        aside={<button className="btn-sun py-3" onClick={() => setOffering(true)}><Icon name="plus" className="h-4 w-4" /> Offer a session</button>} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Price">
              {PRICES.map(([v, label]) => <button key={v} className="pill" aria-pressed={maxPrice === v} onClick={() => setMaxPrice(v)}>{label}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Distance">
              <Icon name="pin" className="h-4 w-4 text-ink/40" />
              {DISTANCES.map(([v, label]) => <button key={v} className="pill" aria-pressed={km === v} onClick={() => setKm(v)}>{label}</button>)}
            </div>
          </div>
          <p className="text-xs text-ink/45">Distances use approximate postal areas, never your live location.</p>

          {listings === null && [0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-3xl bg-ink/5" />)}
          {listings?.map((l) => {
            const asked = requestedTitles.has(l.title);
            return (
              <article key={l.id} className="card flex gap-4 p-5">
                <span className={`hidden h-14 w-14 shrink-0 place-items-center rounded-2xl font-display text-lg font-bold sm:grid ${tileColour(l.skill_label)}`}>
                  {initials(l.skill_label)}
                </span>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-lg font-bold leading-snug">{l.title}</h3>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                        <span className="chip">{l.skill_label}</span>
                        <span className="chip">{MODE[l.mode] ?? l.mode.replace("_", " ")}</span>
                        {l.distance_km != null && <span className="chip"><Icon name="pin" className="h-3 w-3" />{l.distance_km} km, {l.area_label}</span>}
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${l.price_lkr ? "bg-ink text-white" : "bg-leaf-100 text-leaf-700"}`}>
                      {l.price_lkr ? `Rs. ${l.price_lkr.toLocaleString("en-LK")}` : "Free"}
                    </span>
                  </div>
                  <p className="text-sm text-ink/65">{l.description}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {asked ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700">
                        <Icon name="check" className="h-4 w-4" /> Requested
                      </span>
                    ) : (
                      <button className="btn" disabled={pending === l.id} onClick={() => request(l)}>
                        {pending === l.id && <Spinner />} Request a session
                      </button>
                    )}
                    <button className="rounded-full px-3 py-2 text-sm font-medium text-ink/45 hover:text-hib-700"
                            onClick={() => { setReporting(reporting === l.id ? null : l.id); setReason(""); }}>Report</button>
                  </div>
                  {reporting === l.id && (
                    <form className="flex animate-page gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); report(l.id); }}>
                      <input autoFocus className="input" placeholder="What's wrong with this listing?" value={reason} onChange={(e) => setReason(e.target.value)} />
                      <button className="btn-ghost shrink-0" disabled={!reason.trim()}>Send report</button>
                    </form>
                  )}
                </div>
              </article>
            );
          })}
          {listings?.length === 0 && (
            <div className="card py-10 text-center">
              <p className="font-display text-lg font-bold">No sessions match these filters</p>
              <p className="muted mt-1">Try a wider distance or any price, or be the first to offer one.</p>
            </div>
          )}
        </section>

        <aside className="space-y-4 lg:sticky lg:top-24">
          {offering && <OfferForm onClose={() => setOffering(false)} onPublished={() => { setOffering(false); load(); toast("Published. Students can now request your session."); }} />}

          <div className="card space-y-3 p-5">
            <h2 className="h1">My sessions</h2>
            {requests.map((r) => (
              <button key={r.id} onClick={() => setOpen(open?.id === r.id ? null : r)}
                      className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${open?.id === r.id ? "border-brand-500 bg-brand-50" : "border-ink/10 hover:border-ink/25"}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${r.role === "tutor" ? "bg-sun-100 text-sun-700" : "bg-brand-100 text-brand-700"}`}>
                  <Icon name={r.role === "tutor" ? "spark" : "chat"} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{r.listing_title}</span>
                  <span className="text-xs text-ink/50">{r.role === "tutor" ? "You're teaching" : "You're learning"}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${STATUS[r.status] ?? "bg-ink/8"}`}>{r.status}</span>
              </button>
            ))}
            {!requests.length && <p className="muted">Sessions you request or teach show up here, with a chat for each one.</p>}
          </div>
          {open && <Thread req={open} onChange={load} onClose={() => setOpen(null)} />}
        </aside>
      </div>
    </>
  );
}

function OfferForm({ onClose, onPublished }: { onClose: () => void; onPublished: () => void }) {
  const [form, setForm] = useState({ q: "", skill: null as Skill | null, title: "", description: "", price_lkr: "0", mode: "online" });
  const [hits, setHits] = useState<Skill[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (form.q.length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<Skill[]>("/skills/search" + qs({ q: form.q })).then(setHits), 250);
    return () => clearTimeout(t);
  }, [form.q]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!form.skill) return setErr("Pick the skill you will teach.");
    setBusy(true);
    try {
      await api("/marketplace/listings", { method: "POST", json: {
        skill_uri: form.skill.uri, title: form.title, description: form.description,
        price_lkr: Number(form.price_lkr), mode: form.mode } });
      onPublished();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={create} className="card animate-pop space-y-3 border-sun-300 p-5">
      <div className="flex items-center justify-between">
        <h2 className="h1">Offer a session</h2>
        <button type="button" aria-label="Close" className="rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button>
      </div>
      {form.skill ? (
        <div className="flex items-center justify-between rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm font-semibold text-brand-800">
          {form.skill.label}
          <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => setForm({ ...form, skill: null })}>Change</button>
        </div>
      ) : (
        <div className="relative">
          <input className="input" placeholder="Which skill will you teach?" value={form.q} autoFocus onChange={(e) => setForm({ ...form, q: e.target.value })} />
          {hits.length > 0 && <ul className="absolute z-20 mt-2 max-h-56 w-full overflow-auto rounded-2xl border border-ink/10 bg-white p-1.5 shadow-xl">
            {hits.map((h) => <li key={h.uri}><button type="button" className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-brand-50"
              onClick={() => setForm({ ...form, skill: h, q: "" })}>{h.label}</button></li>)}</ul>}
        </div>
      )}
      <input className="input" required placeholder="Title, e.g. Git basics in one evening" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <textarea className="input min-h-24" required placeholder="What will you cover?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-ink/55">Price (Rs.)
          <input className="input mt-1" type="number" min={0} value={form.price_lkr} onChange={(e) => setForm({ ...form, price_lkr: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-ink/55">Where
          <select className="input mt-1" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
            <option value="online">Online</option><option value="in_person">In person</option><option value="both">Both</option>
          </select>
        </label>
      </div>
      {err && <p className="text-sm text-hib-700">{err}</p>}
      <button className="btn w-full" disabled={busy}>{busy && <Spinner />} Publish</button>
    </form>
  );
}

function Thread({ req, onChange, onClose }: { req: Req; onChange: () => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [body, setBody] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const load = () => api<Msg[]>(`/marketplace/requests/${req.id}/messages`).then(setMsgs);
  useEffect(() => { load(); }, [req.id]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs.length]);
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const status = (s: string) => api(`/marketplace/requests/${req.id}/status` + qs({ status: s }), { method: "POST" })
    .then(onChange).catch((e) => toast((e as Error).message, "error"));
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || sending) return;
    setSending(true);
    try {
      await api(`/marketplace/requests/${req.id}/messages`, { method: "POST", json: { body: body.trim() } });
      setBody(""); load();
    } catch (err) { toast((err as Error).message, "error"); }
    finally { setSending(false); }
  }
  return (
    <div className="card animate-page space-y-3 p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-lg font-bold leading-snug">{req.listing_title}</h3>
        <button aria-label="Close chat" className="rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {req.role === "tutor" && req.status === "requested" && <>
          <button className="btn py-2" onClick={() => status("accepted")}>Accept</button>
          <button className="btn-ghost" onClick={() => status("declined")}>Decline</button></>}
        {req.role === "tutor" && req.status === "accepted" && <button className="btn-sun py-2" onClick={() => status("completed")}>Mark completed</button>}
        {req.role === "learner" && req.status === "requested" && <button className="btn-ghost" onClick={() => status("cancelled")}>Cancel request</button>}
      </div>
      <div className="max-h-72 space-y-2 overflow-auto rounded-2xl bg-paper p-3">
        {msgs.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <span className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${m.mine ? "rounded-br-md bg-brand-600 text-white" : "rounded-bl-md bg-white"}`}>{m.body}</span>
          </div>
        ))}
        {!msgs.length && <p className="py-4 text-center text-xs text-ink/45">Say hello and agree on a time.</p>}
        <div ref={end} />
      </div>
      <form className="flex gap-2" onSubmit={send}>
        <input className="input rounded-full" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message" required />
        <button className="btn shrink-0 px-3.5" aria-label="Send" disabled={sending || !body.trim()}>{sending ? <Spinner /> : <Icon name="send" className="h-4 w-4" />}</button>
      </form>
    </div>
  );
}
