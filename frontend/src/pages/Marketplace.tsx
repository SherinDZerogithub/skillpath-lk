import { useEffect, useRef, useState } from "react";
import { api, ApiError, qs, Skill } from "../api";
import { AVATAR, AvatarColour, Icon, LoadError, PageHeader, Sheet, Spinner, initials, tileColour, useMediaQuery, usePolling, useToast } from "../ui";
import { Link } from "react-router-dom";

type Listing = { id: number; title: string; description: string; price_lkr: number; mode: string; skill_label: string; skill_profile_source: string | null;
  area_label: string | null; distance_km: number | null; tutor: { name: string; department: string | null; avatar_colour: AvatarColour; sessions_completed: number } };
type OwnListing = { id: number; title: string; description: string; skill_uri: string; skill_label: string; price_lkr: number; mode: string; area_label: string | null; status: string; open_requests: number };
type Req = { id: number; listing_id: number; listing_title: string; status: string; role: "tutor" | "learner"; note: string | null;
  other_name: string; other_avatar_colour: AvatarColour; price_lkr: number; newest_message_id?: number | null };
type Msg = { id: number; mine: boolean; body: string; created_at: string; localStatus?: "sending" | "failed"; serverId?: number };
type Location = { status: "ok" | "missing" | "unknown"; area_label: string | null };

const PRICES = [["", "Any price"], ["0", "Free"], ["500", "Up to Rs. 500"], ["1000", "Up to Rs. 1,000"]] as const;
const PAYMENT_NOTICE = "Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.";
// Peer-session rules shared with the mobile app (mobile/src/lib/marketplace.ts). The backend is the source of
// truth: ALLOWED_TRANSITIONS in backend/app/routers/marketplace.py. This copy only decides which buttons to show;
// the tutor accepts, declines and completes, the learner cancels. Keep all three in step.
const DISTANCES = [["", "Any distance"], ["5", "More than 5 km"], ["20", "More than 20 km"], ["50", "More than 50 km"]] as const;
const TRANSITIONS: Record<string, readonly string[]> = {
  requested: ["accepted", "declined", "cancelled"],
  accepted: ["completed", "cancelled"],
  completed: [], declined: [], cancelled: [],
};
const canMove = (from: string, to: string) => TRANSITIONS[from]?.includes(to) ?? false;
const MODE: Record<string, string> = { online: "Online", in_person: "In person", both: "Online or in person" };
const STATUS: Record<string, string> = {
  requested: "bg-sun-100 text-sun-700", accepted: "bg-brand-100 text-brand-800", completed: "bg-leaf-100 text-leaf-700",
  declined: "bg-hib-100 text-hib-700", cancelled: "bg-ink/8 text-ink/55",
};

export default function Marketplace() {
  const toast = useToast();
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [ownListings, setOwnListings] = useState<OwnListing[]>([]);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [listingsError, setListingsError] = useState("");
  const [requests, setRequests] = useState<Req[]>([]);
  const [maxPrice, setMaxPrice] = useState("");
  const [km, setKm] = useState("");
  const [areaLabel, setAreaLabel] = useState("");
  const [places, setPlaces] = useState<string[]>([]);
  const [open, setOpen] = useState<Req | null>(null);
  const [offering, setOffering] = useState(false);
  const [editing, setEditing] = useState<OwnListing | null>(null);
  const [reporting, setReporting] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [allowPaid, setAllowPaid] = useState(false);
  const [paymentInfo, setPaymentInfo] = useState<number | null>(null);
  const previousRequests = useRef<Req[] | null>(null);
  const expectedChanges = useRef(new Map<number, { status: string; timer: number }>());
  const sheetOpener = useRef<HTMLElement | null>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  function showOffer(opener: HTMLElement) {
    sheetOpener.current = opener;
    if (!isDesktop) setOpen(null);
    setOffering(true);
  }
  function showThread(req: Req, opener: HTMLElement) {
    sheetOpener.current = opener;
    if (!isDesktop) setOffering(false);
    setOpen(req);
  }

  useEffect(() => { api<Location>("/marketplace/location").then((loc) => { setLocation(loc); if (loc.status !== "ok") setKm(""); }).catch(() => setLocation(null)); }, []);
  useEffect(() => { api<string[]>("/marketplace/locations").then(setPlaces).catch(() => setPlaces([])); }, []);
  useEffect(() => { api<{ allow_paid_sessions: boolean }>("/config").then((c) => setAllowPaid(c.allow_paid_sessions)).catch(() => {}); }, []);

  const applyRequests = (r: Req[], { notify }: { notify: boolean }) => {
    const before = previousRequests.current;
    if (notify && before) for (const item of r) {
      const old = before.find((x) => x.id === item.id);
      if (!old && item.role === "tutor") { toast(`${item.other_name} requested "${item.listing_title}"`, "info"); continue; }
      if (!old || old.status === item.status) continue;
      const expected = expectedChanges.current.get(item.id);
      if (expected?.status === item.status) {
        window.clearTimeout(expected.timer);
        expectedChanges.current.delete(item.id);
        continue;
      }
      const friendly = ({ requested: "requested", accepted: "accepted", declined: "declined", completed: "completed", cancelled: "cancelled" } as Record<string, string>)[item.status] ?? "updated";
      if (old.role === "learner" && item.status === "accepted") toast(`${item.other_name} accepted your request for "${item.listing_title}"`, "info");
      else if (old.role === "learner" && item.status === "declined") toast(`${item.other_name} declined your request for "${item.listing_title}"`, "info");
      else if (old.role === "learner" && item.status === "completed") toast(`${item.other_name} marked "${item.listing_title}" as completed`, "info");
      else if (old.role === "tutor" && item.status === "cancelled") toast(`${item.other_name} cancelled their request for "${item.listing_title}"`, "info");
      else toast(`"${item.listing_title}" is now ${friendly}`, "info");
    }
    previousRequests.current = r;
    setRequests(r);
    setOpen((o) => (o ? r.find((x) => x.id === o.id) ?? null : o));
  };
  const noteStatusIntent = (id: number, status: string) => {
    const prior = expectedChanges.current.get(id);
    if (prior) window.clearTimeout(prior.timer);
    const timer = window.setTimeout(() => expectedChanges.current.delete(id), 120_000);
    expectedChanges.current.set(id, { status, timer });
  };
  const clearStatusIntent = (id: number, status: string) => {
    const expected = expectedChanges.current.get(id);
    if (expected?.status === status) { window.clearTimeout(expected.timer); expectedChanges.current.delete(id); }
  };

  const load = () => {
    setListingsError("");
    if (listings === null) setListingsLoading(true);
    const listingLoad = Promise.all([
      api<Listing[]>("/marketplace/listings" + qs({ max_price_lkr: maxPrice, more_than_km: km, area_label: areaLabel, session_mode: "in_person" })),
      api<Listing[]>("/marketplace/listings" + qs({ max_price_lkr: maxPrice, session_mode: "online" })),
    ]).then(([inPerson, online]) => setListings([...inPerson, ...online])).catch((e: unknown) => {
      if (listings !== null) toast((e as Error).message, "error"); else setListingsError((e as Error).message);
    }).finally(() => setListingsLoading(false));
    const requestsLoad = api<Req[]>("/marketplace/requests").then((r) => { applyRequests(r, { notify: false }); return r; }).catch(() => [] as Req[]);
    const mineLoad = api<OwnListing[]>("/marketplace/listings/mine").then(setOwnListings).catch(() => {});
    return Promise.all([listingLoad, requestsLoad, mineLoad]).then(([, r]) => r);
  };
  useEffect(() => { void load(); }, [maxPrice, km, areaLabel]);

  const refreshRequests = () => api<Req[]>("/marketplace/requests").then((r) => applyRequests(r, { notify: true })).catch(() => {});
  usePolling(refreshRequests, 30_000, true);
  useEffect(() => { api<Req[]>("/marketplace/requests").then((r) => applyRequests(r, { notify: false })).catch(() => {}); }, []);
  useEffect(() => () => { for (const expected of expectedChanges.current.values()) window.clearTimeout(expected.timer); }, []);

  const myOpen = new Map(requests.filter((r) => r.role === "learner" && ["requested", "accepted"].includes(r.status)).map((r) => [r.listing_id, r]));

  async function request(l: Listing, opener: HTMLElement) {
    setPending(l.id);
    try {
      await api(`/marketplace/listings/${l.id}/requests`, { method: "POST", json: {} });
      toast(`Requested "${l.title}". The tutor will reply in My sessions.`);
      load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast("You've already requested this one. Opening the chat.");
        sheetOpener.current = opener;
        const response = e.detail?.request_id;
        void load().then((r) => {
          const existing = Number.isInteger(response) ? r.find((item) => item.id === response) : undefined;
          if (existing) showThread(existing, opener);
        });
      } else if (e instanceof ApiError && e.status === 404) {
        // Closed by the tutor or hidden by the CGU since the list loaded: drop the stale card and refresh.
        toast("This session is no longer available.", "error");
        setListings((rows) => rows?.filter((row) => row.id !== l.id) ?? rows);
        void load();
      } else toast((e as Error).message, "error");
    }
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

  async function manageListing(l: OwnListing) {
    if (l.status === "hidden") return;
    const nextStatus = l.status === "active" ? "closed" : "active";
    if (!window.confirm(l.status === "active"
      ? `Students won't be able to request this session any more. Your ${l.open_requests} open sessions stay open.`
      : "Reopen this listing?")) return;
    try { await api(`/marketplace/listings/${l.id}`, { method: "PATCH", json: { status: nextStatus } }); await load(); toast(nextStatus === "closed" ? "Listing closed." : "Listing reopened."); }
    catch (e) { toast((e as Error).message, "error"); }
  }
  async function respondToRequest(req: Req, status: "accepted" | "declined") {
    noteStatusIntent(req.id, status);
    try {
      await api(`/marketplace/requests/${req.id}/status` + qs({ status }), { method: "POST" });
      await load();
      toast(status === "accepted" ? `Accepted ${req.other_name}'s request.` : `Declined ${req.other_name}'s request.`);
    } catch (e) {
      clearStatusIntent(req.id, status);
      toast((e as Error).message, "error");
      void load();
    }
  }
  function showEdit(l: OwnListing, opener: HTMLElement) { sheetOpener.current = opener; if (!isDesktop) setOpen(null); setEditing(l); }

  return (
    <>
      <PageHeader title="Peer sessions"
        subtitle={`Learn a skill from another student who already knows it, or teach one you're good at.${allowPaid ? "" : " All sessions are free while SkillPath is being tested."}`}
        aside={<button className="btn-sun py-3" onClick={(event) => showOffer(event.currentTarget)}><Icon name="plus" className="h-4 w-4" /> Offer a session</button>} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {allowPaid && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Price">
              {PRICES.map(([v, label]) => <button key={v} className="pill" aria-pressed={maxPrice === v} onClick={() => setMaxPrice(v)}>{label}</button>)}
            </div>}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="In-person distance">
              <Icon name="pin" className="h-4 w-4 text-ink/40" />
              {DISTANCES.map(([v, label]) => <button key={v} className={`pill ${location && location.status !== "ok" ? "cursor-not-allowed opacity-40" : ""}`} aria-pressed={km === v} aria-disabled={location !== null && location.status !== "ok"} disabled={location !== null && location.status !== "ok"} onClick={() => setKm(v)}>{label}</button>)}
            </div>
            {places.length > 0 && <label className="flex items-center gap-2 text-sm font-medium text-ink/70">
              <Icon name="pin" className="h-4 w-4 text-ink/40" />
              <span>Place</span>
              <select className="input w-auto min-w-40 py-2" value={areaLabel} onChange={(e) => setAreaLabel(e.target.value)} aria-label="Filter in-person sessions by place">
                <option value="">All places</option>
                {places.map((place) => <option key={place} value={place}>{place}</option>)}
              </select>
            </label>}
          </div>
          {location?.status === "ok" ? (
            <p className="text-xs text-ink/45">In-person distances from {location.area_label}, using approximate postal areas, never your live location.</p>
          ) : location && (
            <p className="w-fit rounded-xl bg-sun-50 px-3 py-2 text-xs text-sun-800">{location.status === "missing" ? <>Add your postal code in <Link className="font-semibold underline" to="/settings#privacy">Settings</Link> to filter by distance.</> : <>We don't recognise your postal code, so distance filters are off. <Link className="font-semibold underline" to="/settings#privacy">Fix it in Settings.</Link></>}</p>
          )}

          {listings === null && listingsLoading && [0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-3xl bg-ink/5" />)}
          {listings === null && listingsError && <LoadError message={listingsError} onRetry={() => void load()} retrying={listingsLoading} />}
          {listings && <h2 className="h1 pt-2">In-person sessions</h2>}
          {listings?.filter((l) => l.mode !== "online").map((l) => {
            const existing = myOpen.get(l.id);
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
                        {l.skill_profile_source && <span className="chip">On profile · {l.skill_profile_source === "manual" ? "added by tutor" : `from ${l.skill_profile_source}`}</span>}
                        <span className="chip">{MODE[l.mode] ?? l.mode.replace("_", " ")}</span>
                        {l.distance_km != null && <span className="chip"><Icon name="pin" className="h-3 w-3" />{l.distance_km} km, {l.area_label}</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className={`rounded-full px-3 py-1 text-sm font-bold ${l.price_lkr ? "bg-ink text-white" : "bg-leaf-100 text-leaf-700"}`}>
                        {allowPaid && l.price_lkr ? `Rs. ${l.price_lkr.toLocaleString("en-LK")}` : "Free"}
                      </span>
                      {allowPaid && l.price_lkr > 0 && <button type="button" aria-label="Payment information" aria-expanded={paymentInfo === l.id} className="hit-44 grid h-7 w-7 place-items-center rounded-full text-ink/50 hover:bg-paper" onClick={() => setPaymentInfo(paymentInfo === l.id ? null : l.id)}><Icon name="info" className="h-4 w-4" /></button>}
                    </div>
                  </div>
                  {allowPaid && l.price_lkr > 0 && paymentInfo === l.id && <p className="text-xs text-ink/55">{PAYMENT_NOTICE}</p>}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink/55">
                    <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${AVATAR[l.tutor.avatar_colour]}`}>{l.tutor.name[0]?.toUpperCase()}</span>
                    <span className="font-semibold text-ink">{l.tutor.name}</span>
                    {l.tutor.department && <span>· {l.tutor.department}</span>}
                    <span>· {l.tutor.sessions_completed > 0 ? `${l.tutor.sessions_completed} sessions taught` : "New tutor"}</span>
                  </div>
                  <p className="text-sm text-ink/65">{l.description}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {existing ? (
                      <>
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold ${existing.status === "accepted" ? "bg-brand-100 text-brand-800" : "bg-brand-50 text-brand-700"}`}>
                          <Icon name="check" className="h-4 w-4" /> {existing.status === "accepted" ? "Accepted" : "Requested"}
                        </span>
                        <button className="rounded-full px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50" onClick={(event) => showThread(existing, event.currentTarget)}>Open chat</button>
                      </>
                    ) : (
                      <button className="btn" disabled={pending === l.id} onClick={(event) => request(l, event.currentTarget)}>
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
          {listings && listings.filter((l) => l.mode !== "online").length === 0 && (
            <div className="card py-10 text-center">
              <p className="font-display text-lg font-bold">No sessions match these filters</p>
              <p className="muted mt-1">Try another distance or price, or be the first to offer one.</p>
            </div>
          )}
          {listings && <h2 className="h1 pt-5">Online sessions</h2>}
          {listings?.filter((l) => l.mode !== "in_person").map((l) => {
            const existing = myOpen.get(l.id);
            return <article key={`online-${l.id}`} className="card flex gap-4 p-5">
              <span className={`hidden h-14 w-14 shrink-0 place-items-center rounded-2xl font-display text-lg font-bold sm:grid ${tileColour(l.skill_label)}`}>{initials(l.skill_label)}</span>
              <div className="min-w-0 flex-1 space-y-2"><h3 className="font-display text-lg font-bold leading-snug">{l.title}</h3>
                <div className="flex flex-wrap gap-1.5 text-xs"><span className="chip">{l.skill_label}</span><span className="chip">{MODE[l.mode] ?? l.mode}</span></div>
                <p className="text-sm text-ink/65">{l.description}</p>
                <p className="text-xs text-ink/55">{l.tutor.name}{l.tutor.department ? ` · ${l.tutor.department}` : ""}</p>
                {existing ? <button className="btn-ghost" onClick={(event) => showThread(existing, event.currentTarget)}>Open chat</button> : <button className="btn" disabled={pending === l.id} onClick={(event) => request(l, event.currentTarget)}>{pending === l.id && <Spinner />} Request a session</button>}
              </div>
            </article>;
          })}
          {listings && listings.filter((l) => l.mode !== "in_person").length === 0 && (
            <div className="card py-8 text-center"><p className="font-display font-bold">No online sessions yet</p><p className="muted mt-1">Check back later or offer one yourself.</p></div>
          )}
        </section>

        <aside className="space-y-4 lg:sticky lg:top-24">
          {isDesktop && offering && <OfferForm allowPaid={allowPaid} locationStatus={location?.status ?? null} onClose={() => setOffering(false)} onPublished={() => { setOffering(false); load(); toast("Published. Students can now request your session."); }} />}
          {isDesktop && editing && <OfferForm key={editing.id} allowPaid={allowPaid} locationStatus={location?.status ?? null} listing={editing} onClose={() => setEditing(null)} onPublished={() => { setEditing(null); load(); toast("Changes saved."); }} />}

          <div className="card space-y-3 p-5">
            <h2 className="h1">My listings</h2>
            {!ownListings.length && <><p className="muted">Sessions you offer show up here.</p><button className="btn-sun" onClick={(event) => showOffer(event.currentTarget)}><Icon name="plus" className="h-4 w-4" /> Offer a session</button></>}
            {ownListings.map((l) => <div key={l.id} className="space-y-2 border-t border-ink/10 pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-semibold">{l.title}</p><p className="text-xs text-ink/55">{l.skill_label} · {MODE[l.mode] ?? l.mode.replace("_", " ")} · {allowPaid && l.price_lkr ? `Rs. ${l.price_lkr.toLocaleString("en-LK")}` : "Free"}</p></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${l.status === "active" ? "bg-leaf-100 text-leaf-700" : l.status === "hidden" ? "bg-hib-100 text-hib-700" : "bg-ink/8 text-ink/60"}`}>{l.status === "active" ? "Active" : l.status === "hidden" ? "Hidden by CGU" : "Closed"}</span></div>
              {l.open_requests > 0 && <p className="text-xs text-ink/55">{l.open_requests} open sessions</p>}
              {l.status === "hidden" ? <p className="text-xs text-ink/55">The Career Guidance Unit has hidden this listing.</p> : <div className="flex gap-2"><button className="btn-ghost" onClick={(event) => showEdit(l, event.currentTarget)}>Edit</button><button className="btn-ghost" onClick={() => void manageListing(l)}>{l.status === "active" ? "Close" : "Reopen"}</button></div>}
            </div>)}
          </div>

          <div className="card space-y-3 p-5">
            <h2 className="h1">My sessions</h2>
            {requests.map((r) => {
              let seen: Record<string, number> = {};
              try { seen = JSON.parse(localStorage.getItem("skillpath_seen_msgs") || "{}"); } catch { /* use empty read state */ }
              const unread = r.newest_message_id != null && r.newest_message_id > (seen[String(r.id)] ?? 0);
              return (
              <div key={r.id} className={`rounded-2xl border p-3 transition ${open?.id === r.id ? "border-brand-500 bg-brand-50" : "border-ink/10"}`}>
                <button onClick={(event) => open?.id === r.id ? setOpen(null) : showThread(r, event.currentTarget)}
                        className="flex w-full items-center gap-3 text-left">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${AVATAR[r.other_avatar_colour]}`}>
                    {r.other_name[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{r.listing_title}</span>
                    <span className="text-xs text-ink/50">{r.role === "tutor" ? "You're teaching" : "You're learning"} · with {r.other_name}</span>
                  </span>
                  {unread && <span aria-label="Unread messages" className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold capitalize ${STATUS[r.status] ?? "bg-ink/8"}`}>{r.status}</span>
                </button>
                {r.role === "tutor" && r.status === "requested" && <div className="mt-2 flex items-center gap-2 pl-12">
                  <button className="btn py-1.5 text-sm" onClick={() => void respondToRequest(r, "accepted")}>Accept</button>
                  <button className="btn-ghost py-1.5 text-sm" onClick={() => void respondToRequest(r, "declined")}>Decline</button>
                  <button className="ml-auto rounded-full px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50" onClick={(event) => showThread(r, event.currentTarget)}>Chat</button>
                </div>}
              </div>);
            })}
            {!requests.length && <p className="muted">Sessions you request or teach show up here, with a chat for each one.</p>}
          </div>
          {isDesktop && open && <Thread req={open} allowPaid={allowPaid} onChange={load} onStatusIntent={noteStatusIntent} onStatusFailure={clearStatusIntent} onClose={() => setOpen(null)} />}
        </aside>
      </div>
      {!isDesktop && offering && <Sheet title="Offer a session" returnFocusTo={sheetOpener.current} onClose={() => setOffering(false)}>
        <OfferForm allowPaid={allowPaid} locationStatus={location?.status ?? null} onClose={() => setOffering(false)} onPublished={() => { setOffering(false); load(); toast("Published. Students can now request your session."); }} />
      </Sheet>}
      {!isDesktop && editing && <Sheet title="Edit listing" returnFocusTo={sheetOpener.current} onClose={() => setEditing(null)}>
        <OfferForm key={editing.id} allowPaid={allowPaid} locationStatus={location?.status ?? null} listing={editing} onClose={() => setEditing(null)} onPublished={() => { setEditing(null); load(); toast("Changes saved."); }} />
      </Sheet>}
      {!isDesktop && open && <Sheet title={open.listing_title} returnFocusTo={sheetOpener.current} onClose={() => setOpen(null)}>
        <Thread req={open} allowPaid={allowPaid} onChange={load} onStatusIntent={noteStatusIntent} onStatusFailure={clearStatusIntent} onClose={() => setOpen(null)} fullHeight />
      </Sheet>}
    </>
  );
}

function OfferForm({ allowPaid, locationStatus, onClose, onPublished, listing }: { allowPaid: boolean; locationStatus: Location["status"] | null; onClose: () => void; onPublished: () => void; listing?: OwnListing }) {
  const toast = useToast();
  const [form, setForm] = useState({ q: "", skill: listing ? { uri: listing.skill_uri, label: listing.skill_label } as Skill : null as Skill | null, title: listing?.title ?? "", description: listing?.description ?? "", price_lkr: String(listing?.price_lkr ?? 0), mode: listing?.mode ?? "online" });
  const [profileSkills, setProfileSkills] = useState<{ skill_uri: string; label: string; source: string }[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ skills: { skill_uri: string; label: string; source: string; confirmed: boolean }[] }>("/profile")
      .then((profile) => setProfileSkills(profile.skills.filter((skill) => skill.confirmed)))
      .catch((e: Error) => setErr(e.message));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (!form.skill) return setErr("Pick the skill you will teach.");
    setBusy(true);
    try {
      const values = { title: form.title, description: form.description, price_lkr: allowPaid ? Number(form.price_lkr) : 0, mode: form.mode };
      if (listing) await api(`/marketplace/listings/${listing.id}`, { method: "PATCH", json: values });
      else await api("/marketplace/listings", { method: "POST", json: { skill_uri: form.skill.uri, ...values } });
      onPublished();
    } catch (e) { setErr((e as Error).message); toast((e as Error).message, "error"); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={create} className="card animate-pop space-y-3 border-sun-300 p-5">
      <div className="flex items-center justify-between">
        <h2 className="h1">{listing ? "Edit listing" : "Offer a session"}</h2>
        <button type="button" aria-label="Close" className="hit-44 rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button>
      </div>
      <label className="block text-xs font-semibold text-ink/65">Skill you’ll teach
        <select className="input mt-1" value={form.skill?.uri ?? ""} disabled={!!listing} required onChange={(e) => {
          const selected = profileSkills.find((skill) => skill.skill_uri === e.target.value);
          setForm({ ...form, skill: selected ? { uri: selected.skill_uri, label: selected.label } : null });
        }}>
          <option value="">Choose from your confirmed profile skills</option>
          {listing && form.skill && !profileSkills.some((skill) => skill.skill_uri === form.skill?.uri) && <option value={form.skill.uri}>{form.skill.label} (existing listing)</option>}
          {profileSkills.map((skill) => <option key={skill.skill_uri} value={skill.skill_uri}>{skill.label} · {skill.source === "manual" ? "Added to profile" : `From ${skill.source}`}</option>)}
        </select>
      </label>
      <p className="text-xs text-ink/50">Only skills you’ve confirmed on your profile can be offered. The source is shown as context; SkillPath doesn’t verify proficiency levels.</p>
      <input className="input" required placeholder="Title, e.g. Git basics in one evening" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <textarea className="input min-h-24" required placeholder="What will you cover?" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        {allowPaid && <label className="text-xs font-semibold text-ink/55">Price (Rs.)
          <input className="input mt-1" type="number" min={0} value={form.price_lkr} onChange={(e) => setForm({ ...form, price_lkr: e.target.value })} />
          <span className="mt-1 block font-normal">{PAYMENT_NOTICE}</span>
        </label>}
        <label className="text-xs font-semibold text-ink/55">Where
          <select className="input mt-1" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
            <option value="online">Online</option><option value="in_person">In person</option><option value="both">Both</option>
          </select>
          {!allowPaid && <span className="mt-1 block font-normal">Sessions are free while SkillPath is being tested.</span>}
        </label>
      </div>
      {(form.mode === "in_person" || form.mode === "both") && locationStatus !== "ok" && <p className="rounded-xl bg-sun-50 px-3 py-2 text-xs text-sun-800">Add your postal code in Settings so nearby students can find this session. Without it, it won't appear in distance searches.</p>}
      {err && <p className="text-sm text-hib-700">{err}</p>}
      <button className="btn w-full" disabled={busy}>{busy && <Spinner />}{listing ? "Save changes" : "Publish"}</button>
    </form>
  );
}

function Thread({ req, allowPaid, onChange, onStatusIntent, onStatusFailure, onClose, fullHeight = false }: { req: Req; allowPaid: boolean; onChange: () => void; onStatusIntent: (id: number, status: string) => void; onStatusFailure: (id: number, status: string) => void; onClose: () => void; fullHeight?: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [clockNow, setClockNow] = useState(Date.now());
  const [pollFailed, setPollFailed] = useState(false);
  const [newMessages, setNewMessages] = useState(false);
  const [pollMs, setPollMs] = useState(10_000);
  const [refreshing, setRefreshing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<Msg[]>([]);
  const busy = useRef(false);
  const sendingIds = useRef(new Set<number>());
  const nearBottom = useRef(true);
  const saveMsgs = (next: Msg[]) => { msgsRef.current = next; setMsgs(next); };
  const fetchMessages = async (full = false) => {
    if (busy.current || (sendingIds.current.size > 0 && !full)) return;
    busy.current = true;
    try {
      const positive = msgsRef.current.filter((m) => m.id > 0);
      const after = full ? undefined : positive.reduce((max, m) => Math.max(max, m.id), 0);
      const incoming = await api<Msg[]>(`/marketplace/requests/${req.id}/messages${after === undefined ? "" : qs({ after_id: after })}`);
      const existing = msgsRef.current;
      const receivedIds = new Set(incoming.map((m) => m.id));
      const pending = existing.filter((m) => m.id < 0 && (!m.serverId || !receivedIds.has(m.serverId)));
      const all = full ? incoming : [...existing.filter((m) => m.id > 0), ...incoming];
      const unique = [...new Map(all.map((m) => [m.id, m])).values()].sort((a, b) => a.id - b.id);
      saveMsgs([...unique, ...pending]);
      const latest = incoming.reduce((max, m) => Math.max(max, m.id), after ?? 0);
      if (latest > 0) {
        try {
          const seen = JSON.parse(localStorage.getItem("skillpath_seen_msgs") || "{}") as Record<string, number>;
          seen[String(req.id)] = Math.max(seen[String(req.id)] ?? 0, latest);
          localStorage.setItem("skillpath_seen_msgs", JSON.stringify(seen));
        } catch { /* read state is best effort */ }
      }
      const added = incoming.length > 0;
      setLastUpdated(new Date()); setPollFailed(false); setPollMs(10_000);
      if (added && !nearBottom.current) setNewMessages(true);
      if (added && nearBottom.current) requestAnimationFrame(() => end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch {
      setPollFailed(true); setPollMs(30_000);
    } finally { busy.current = false; setRefreshing(false); }
  };
  useEffect(() => {
    saveMsgs([]); setLastUpdated(null); setPollFailed(false); setNewMessages(false);
    void fetchMessages(true);
  }, [req.id]);
  useEffect(() => {
    if (!lastUpdated) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [lastUpdated]);
  usePolling(() => { void fetchMessages(); }, pollMs, !sending);
  const toast = useToast();
  const [statusError, setStatusError] = useState("");
  useEffect(() => { setStatusError(""); }, [req.id]);
  const status = (s: string) => {
    setStatusError("");
    onStatusIntent(req.id, s);
    return api(`/marketplace/requests/${req.id}/status` + qs({ status: s }), { method: "POST" })
      .then(onChange).catch((e) => {
        onStatusFailure(req.id, s);
        // 409: the session moved on (e.g. the tutor completed it) since this view loaded. Say so here and refresh.
        if (e instanceof ApiError && e.status === 409) { setStatusError((e as Error).message); onChange(); }
        else toast((e as Error).message, "error");
      });
  };
  const cancel = () => {
    if (req.status === "accepted" && !window.confirm(`Cancel this session? ${req.other_name} will see it as cancelled.`)) return;
    void status("cancelled");
  };
  async function sendText(text: string, tempId: number) {
    if (sendingIds.current.has(tempId)) return;
    sendingIds.current.add(tempId);
    saveMsgs(msgsRef.current.map((m) => m.id === tempId ? { ...m, localStatus: "sending" } : m));
    setSending(true);
    let sent = false;
    try {
      const result = await api<{ id: number }>(`/marketplace/requests/${req.id}/messages`, { method: "POST", json: { body: text } });
      sent = true;
      saveMsgs(msgsRef.current.map((m) => m.id === tempId ? { ...m, serverId: result.id } : m));
    } catch {
      saveMsgs(msgsRef.current.map((m) => m.id === tempId ? { ...m, localStatus: "failed" } : m));
    } finally {
      sendingIds.current.delete(tempId);
      setSending(sendingIds.current.size > 0);
    }
    if (sent) await fetchMessages();
  }
  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() || sending) return;
    const text = body.trim(); const id = -Date.now();
    saveMsgs([...msgsRef.current, { id, mine: true, body: text, created_at: new Date().toISOString(), localStatus: "sending" }]);
    setBody(""); nearBottom.current = true;
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: "nearest" }));
    void sendText(text, id);
  }
  const timeLabel = (value: string) => {
    const date = new Date(value); const today = new Date();
    if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    return date.toLocaleDateString([], { day: "numeric", month: "short" });
  };
  return (
    <div className={`card animate-page space-y-3 p-5 ${fullHeight ? "flex h-full min-h-0 flex-col overflow-hidden" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${AVATAR[req.other_avatar_colour]}`}>{req.other_name[0]?.toUpperCase()}</span>
          <div className="min-w-0"><h3 className="truncate font-display text-lg font-bold leading-snug">{req.listing_title}</h3><p className="text-xs text-ink/50">with {req.other_name}</p></div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button aria-label="Check for new messages" title="Check for new messages" className="hit-44 rounded-full p-1.5 hover:bg-paper" disabled={refreshing} onClick={() => { setRefreshing(true); void fetchMessages(); }}><Icon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /></button>
          <button aria-label="Close chat" className="hit-44 rounded-full p-1.5 hover:bg-paper" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {req.role === "tutor" && canMove(req.status, "accepted") && <button className="btn py-2" onClick={() => status("accepted")}>Accept</button>}
        {req.role === "tutor" && canMove(req.status, "declined") && <button className="btn-ghost" onClick={() => status("declined")}>Decline</button>}
        {req.role === "tutor" && canMove(req.status, "completed") && <button className="btn-sun py-2" onClick={() => status("completed")}>Mark completed</button>}
        {req.role === "learner" && canMove(req.status, "cancelled") && <button className="btn-ghost" onClick={cancel}>{req.status === "accepted" ? "Cancel session" : "Cancel request"}</button>}
      </div>
      {statusError && <p role="alert" className="rounded-xl bg-sun-50 px-3 py-2 text-xs text-sun-800">{statusError}</p>}
      {allowPaid && req.price_lkr > 0 && <p className="text-xs text-ink/55">{PAYMENT_NOTICE}</p>}
      <div ref={list} onScroll={(e) => { const el = e.currentTarget; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; if (nearBottom.current) setNewMessages(false); }} className={`relative ${fullHeight ? "min-h-0 flex-1" : "max-h-72"} space-y-2 overflow-auto rounded-2xl bg-paper p-3`}>
        {msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const grouped = prev && prev.mine === m.mine && Math.abs(new Date(m.created_at).getTime() - new Date(prev.created_at).getTime()) <= 5 * 60_000;
          return <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"} ${m.localStatus === "sending" ? "opacity-60" : ""}`}>
            <div className="max-w-[85%]">
              {!grouped && <p className={`mb-0.5 text-[10px] text-ink/40 ${m.mine ? "text-right" : ""}`}>{timeLabel(m.created_at)}</p>}
              <button type="button" aria-label={m.localStatus === "failed" ? "Retry sending message" : undefined} disabled={m.localStatus !== "failed"} onClick={() => { if (m.localStatus === "failed") void sendText(m.body, m.id); }} className={`rounded-2xl px-3.5 py-2 text-left text-sm ${m.mine ? "rounded-br-md bg-brand-600 text-white" : "rounded-bl-md bg-white"} ${m.localStatus === "failed" ? "cursor-pointer ring-1 ring-hib-500" : ""}`}>{m.body}{m.localStatus === "failed" && <span className="block text-[10px] underline">Not sent, tap to retry</span>}</button>
            </div>
          </div>;
        })}
        {!msgs.length && <p className="py-4 text-center text-xs text-ink/45">Say hello and agree on a time.</p>}
        <div ref={end} />
        {newMessages && <button type="button" onClick={() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); setNewMessages(false); }} className="sticky bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white shadow">New messages ↓</button>}
      </div>
      <form className={`flex gap-2 ${fullHeight ? "shrink-0" : ""}`} onSubmit={send}>
        <input className="input rounded-full" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message" required />
        <button className="btn shrink-0 px-3.5" aria-label="Send" disabled={sending || !body.trim()}>{sending ? <Spinner /> : <Icon name="send" className="h-4 w-4" />}</button>
      </form>
      <p className={`text-xs ${fullHeight ? "shrink-0" : ""} ${pollFailed ? "text-hib-700" : "text-ink/45"}`}>{pollFailed ? "Can't reach the server. Retrying…" : `Updates automatically · checked ${lastUpdated ? `${Math.max(0, Math.floor((clockNow - lastUpdated.getTime()) / 1000))}s ago` : "just now"}`}</p>
    </div>
  );
}
