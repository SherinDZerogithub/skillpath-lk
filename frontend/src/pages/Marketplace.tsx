import { useEffect, useState } from "react";
import { api, qs, Skill } from "../api";

type Listing = { id: number; title: string; description: string; price_lkr: number; mode: string; skill_label: string;
  area_label: string | null; distance_km: number | null };
type Req = { id: number; listing_title: string; status: string; role: "tutor" | "learner"; note: string | null };
type Msg = { id: number; mine: boolean; body: string };

export default function Marketplace() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [requests, setRequests] = useState<Req[]>([]);
  const [maxPrice, setMaxPrice] = useState("");
  const [km, setKm] = useState("");
  const [open, setOpen] = useState<Req | null>(null);
  const [form, setForm] = useState({ q: "", skill: null as Skill | null, title: "", description: "", price_lkr: "0", mode: "online" });
  const [hits, setHits] = useState<Skill[]>([]);
  const [err, setErr] = useState("");

  const load = () => {
    api<Listing[]>("/marketplace/listings" + qs({ max_price_lkr: maxPrice, within_km: km })).then(setListings);
    api<Req[]>("/marketplace/requests").then(setRequests);
  };
  useEffect(load, [maxPrice, km]);
  useEffect(() => {
    if (form.q.length < 2) return setHits([]);
    const t = setTimeout(() => api<Skill[]>("/skills/search" + qs({ q: form.q })).then(setHits), 250);
    return () => clearTimeout(t);
  }, [form.q]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!form.skill) return setErr("Pick the skill you will teach");
    try {
      await api("/marketplace/listings", { method: "POST", json: {
        skill_uri: form.skill.uri, title: form.title, description: form.description,
        price_lkr: Number(form.price_lkr), mode: form.mode } });
      setForm({ q: "", skill: null, title: "", description: "", price_lkr: "0", mode: "online" });
      load();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <section className="space-y-4">
        <div className="card flex flex-wrap gap-3">
          <input className="input max-w-[160px]" placeholder="Max price (LKR)" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
          <select className="input max-w-[180px]" value={km} onChange={(e) => setKm(e.target.value)}>
            <option value="">Any distance</option><option value="5">Within 5 km</option>
            <option value="20">Within 20 km</option><option value="50">Within 50 km</option>
          </select>
          <span className="self-center text-xs text-slate-500">Distances use approximate postal areas, never live location.</span>
        </div>
        {listings.map((l) => (
          <div key={l.id} className="card space-y-2">
            <div className="flex justify-between gap-2">
              <div><div className="font-medium">{l.title}</div><div className="text-xs text-slate-500">{l.skill_label} · {l.mode.replace("_", " ")}</div></div>
              <div className="text-right text-sm font-medium">{l.price_lkr ? `Rs. ${l.price_lkr}` : "Free"}
                {l.distance_km != null && <div className="text-xs font-normal text-slate-500">{l.distance_km} km · {l.area_label}</div>}</div>
            </div>
            <p className="text-sm text-slate-600">{l.description}</p>
            <div className="flex gap-2">
              <button className="btn" onClick={() => api(`/marketplace/listings/${l.id}/requests`, { method: "POST", json: {} }).then(load)}>Request a session</button>
              <button className="btn-ghost" onClick={() => { const reason = prompt("What is wrong with this listing?"); if (reason) api("/marketplace/reports", { method: "POST", json: { listing_id: l.id, reason } }); }}>Report</button>
            </div>
          </div>
        ))}
        {!listings.length && <p className="card text-sm text-slate-500">No sessions match these filters.</p>}
      </section>

      <aside className="space-y-4">
        <form onSubmit={create} className="card space-y-2">
          <h2 className="font-semibold">Offer a session</h2>
          {form.skill ? <div className="chip">{form.skill.label} <button type="button" onClick={() => setForm({ ...form, skill: null })}>×</button></div> : (
            <div className="relative">
              <input className="input" placeholder="Skill you can teach" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} />
              {hits.length > 0 && <ul className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-lg border bg-white shadow">
                {hits.map((h) => <li key={h.uri}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                  onClick={() => setForm({ ...form, skill: h, q: "" })}>{h.label}</button></li>)}</ul>}
            </div>
          )}
          <input className="input" required placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <textarea className="input" required placeholder="What will you cover?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-2">
            <input className="input" type="number" min={0} placeholder="Price LKR" value={form.price_lkr} onChange={(e) => setForm({ ...form, price_lkr: e.target.value })} />
            <select className="input" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <option value="online">Online</option><option value="in_person">In person</option><option value="both">Both</option>
            </select>
          </div>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <button className="btn w-full">Publish</button>
        </form>
        <div className="card space-y-2">
          <h2 className="font-semibold">My sessions</h2>
          {requests.map((r) => (
            <button key={r.id} onClick={() => setOpen(r)} className="w-full rounded-lg border p-2 text-left text-sm hover:bg-slate-50">
              {r.listing_title} <span className="text-xs text-slate-500">· {r.role} · {r.status}</span>
            </button>
          ))}
          {!requests.length && <p className="text-sm text-slate-500">No requests yet.</p>}
        </div>
        {open && <Thread req={open} onChange={load} onClose={() => setOpen(null)} />}
      </aside>
    </div>
  );
}

function Thread({ req, onChange, onClose }: { req: Req; onChange: () => void; onClose: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [body, setBody] = useState("");
  const load = () => api<Msg[]>(`/marketplace/requests/${req.id}/messages`).then(setMsgs);
  useEffect(() => { load(); }, [req.id]);
  const status = (s: string) => api(`/marketplace/requests/${req.id}/status` + qs({ status: s }), { method: "POST" }).then(onChange);
  return (
    <div className="card space-y-2">
      <div className="flex justify-between"><h3 className="text-sm font-semibold">{req.listing_title}</h3><button onClick={onClose}>×</button></div>
      <div className="flex gap-2">
        {req.role === "tutor" && req.status === "requested" && <>
          <button className="btn-ghost" onClick={() => status("accepted")}>Accept</button>
          <button className="btn-ghost" onClick={() => status("declined")}>Decline</button></>}
        {req.role === "tutor" && req.status === "accepted" && <button className="btn-ghost" onClick={() => status("completed")}>Mark completed</button>}
        {req.role === "learner" && req.status === "requested" && <button className="btn-ghost" onClick={() => status("cancelled")}>Cancel</button>}
      </div>
      <div className="max-h-60 space-y-1 overflow-auto">
        {msgs.map((m) => <div key={m.id} className={`rounded-lg px-3 py-1.5 text-sm ${m.mine ? "ml-8 bg-indigo-50" : "mr-8 bg-slate-100"}`}>{m.body}</div>)}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); api(`/marketplace/requests/${req.id}/messages`, { method: "POST", json: { body } }).then(() => { setBody(""); load(); }); }}>
        <input className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message" required />
        <button className="btn">Send</button>
      </form>
    </div>
  );
}
