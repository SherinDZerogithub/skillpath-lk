import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useEffect, useRef, useState } from 'react';

import * as Api from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { ReviewKind } from '@/api/endpoints';
import type { Row as DbRow, ReviewHistoryRow } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { lkr } from '@/lib/format';
import { linkHost, openExternal } from '@/lib/openLink';
import { chatTime, dayLabel, fullTime, parseServerTime } from '@/lib/time';
import { Badge, Button, Card, Empty, ErrorBox, Field, Loading, P, Row, Screen, Snackbar, TabStrip } from '@/ui/components';
import { colors } from '@/ui/theme';

type Tab = ReviewKind | 'reports' | 'history';
type Kind = ReviewKind | 'reports';
/** approved/rejected: content decision. hide: hide listing + close report as actioned.
 *  handled: close a message-only report as actioned. dismissed: close the report, change nothing. */
type Act = 'approved' | 'rejected' | 'hide' | 'handled' | 'dismissed';
type Action = { key: string; kind: Kind; id: number; act: Act; reason: string; listingId?: number };
type Snack = { id: number; message: string; actionLabel?: string; onAction?: () => void };

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const UNDO_MS = 7000;
const needsReason = (a: Act) => a === 'rejected' || a === 'hide';
const DONE: Record<Act, string> = { approved: 'Approved', rejected: 'Rejected', hide: 'Listing hidden', handled: 'Report closed', dismissed: 'Report dismissed' };
const QUEUES: Kind[] = ['reports', 'prerequisites', 'salaries', 'resources'];
const TAB_LABEL: Record<Tab, string> = { reports: 'Reports', prerequisites: 'Prerequisites', salaries: 'Salaries', resources: 'Resources', history: 'History' };
const LABEL: Record<Act, string> = { approved: 'Approve', rejected: 'Reject', hide: 'Hide listing', handled: 'Mark handled', dismissed: 'No action needed' };

function explain(a: Act, kind: Kind) {
  switch (a) {
    case 'approved': return `Approving makes this ${kind === 'salaries' ? 'salary' : kind === 'resources' ? 'learning resource' : 'prerequisite'} visible to students.`;
    case 'rejected': return 'Rejecting removes this submission from the review queue.';
    case 'hide': return 'Hiding removes this listing from Peer sessions for all students.';
    case 'handled': return 'Marking this handled closes the report. Nothing else changes.';
    case 'dismissed': return 'Dismissing closes this report without changing the listing.';
  }
}

/** Sends one confirmed action. For "hide", the report is closed only after the hide succeeds. */
async function perform(a: Action) {
  if (a.act === 'approved' || a.act === 'rejected') return Api.decide(a.kind as ReviewKind, a.id, a.act, a.reason);
  if (a.act === 'hide') {
    if (a.listingId == null) throw new Error('This report has no listing to hide.');
    await Api.hideListing(a.listingId, a.reason);
    return Api.closeReport(a.id, 'actioned');
  }
  return Api.closeReport(a.id, a.act === 'handled' ? 'actioned' : 'dismissed');
}

/** Career Guidance Unit: approve or reject career content and handle marketplace reports. */
export default function Review() {
  const { user } = useAuth();
  const qc = useQueryClient();
  // null until the queue first loads; then the first tab with items (Reports if none). The screen stays
  // mounted in the tab navigator, so a choice made here survives leaving and coming back.
  const [chosen, setTab] = useState<Tab | null>(null);
  const q = useQuery({ queryKey: ['cgu-queue'], queryFn: Api.reviewQueue, enabled: user?.role === 'cgu' });
  const history = useQuery({ queryKey: ['cgu-history'], queryFn: () => Api.reviewHistory(50), enabled: user?.role === 'cgu' });
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [technical, setTechnical] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<{ key: string; act: Act } | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string[]>([]);
  const [snack, setSnack] = useState<Snack | null>(null);
  const snackId = useRef(0);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, Action>());

  const showSnack = (message: string, actionLabel?: string, onAction?: () => void) =>
    setSnack({ id: ++snackId.current, message, actionLabel, onAction });
  const setBusy = (key: string, on: boolean) => setSaving((prev) => {
    const next = new Set(prev);
    if (on) next.add(key); else next.delete(key);
    return next;
  });

  const send = async (a: Action) => {
    pending.current.delete(a.key); timers.current.delete(a.key);
    try {
      await perform(a);
      setDone((v) => [...v, a.key]);
      setConfirm((c) => (c?.key === a.key ? null : c));
      setReasons(({ [a.key]: _, ...rest }) => rest);
      showSnack(DONE[a.act]);
      await qc.invalidateQueries({ queryKey: ['cgu-queue'] });
      void qc.invalidateQueries({ queryKey: ['cgu-history'] });
      if (a.act === 'hide' && a.listingId != null) {
        void qc.invalidateQueries({ queryKey: ['listings'] });
        // The listing screen keys its query by the route param (a string).
        void qc.invalidateQueries({ queryKey: ['listing', a.listingId] });
        void qc.invalidateQueries({ queryKey: ['listing', String(a.listingId)] });
      }
    } catch (e) {
      // Leave the confirm panel and reason in place so the reviewer can retry.
      let msg = e instanceof Error ? e.message : String(e);
      if (e instanceof ApiError && e.status === 409) {
        msg = 'Someone else already decided this.';
        showSnack(msg);
        void qc.invalidateQueries({ queryKey: ['cgu-queue'] });
      }
      setErrors((v) => ({ ...v, [a.key]: msg }));
    } finally {
      setBusy(a.key, false);
    }
  };

  const queue = (a: Action) => {
    if (saving.has(a.key) || pending.current.has(a.key)) return; // one request per confirm
    setErrors(({ [a.key]: _, ...rest }) => rest);
    setBusy(a.key, true);
    pending.current.set(a.key, a);
    const timer = setTimeout(() => { void send(a); }, UNDO_MS);
    timers.current.set(a.key, timer);
    showSnack(`${LABEL[a.act]}: sending in 7 seconds.`, 'Undo', () => {
      clearTimeout(timer);
      timers.current.delete(a.key); pending.current.delete(a.key);
      setBusy(a.key, false);
    });
  };

  // Leaving the screen sends anything still waiting out its undo window.
  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    pending.current.forEach((a) => { void perform(a).catch(() => undefined); });
  }, []);

  // First load: pick the first queue with items (adjusting state during render, not in an effect).
  if (chosen === null && q.data) {
    const queues = q.data;
    setTab(QUEUES.find((k) => queues[k].length > 0) ?? 'reports');
  }

  if (user?.role !== 'cgu') return <Screen><Empty icon="lock-closed-outline" title="CGU reviewers only" /></Screen>;
  const data = q.data;
  const tab: Tab = chosen ?? 'reports';
  const pendingRows = (k: Kind): DbRow[] => (data?.[k] ?? []).filter((r) => !done.includes(`${k}:${s(r.id)}`));
  const rows: DbRow[] = tab === 'history' ? [] : pendingRows(tab);

  const actionsFor = (r: DbRow): Act[] =>
    tab === 'reports' ? (r.listing_id != null ? ['hide', 'dismissed'] : ['handled', 'dismissed']) : ['approved', 'rejected'];
  const BTN: Record<Act, { icon?: 'checkmark' | 'close' | 'eye-off-outline'; variant: 'primary' | 'ghost' | 'danger' }> = {
    approved: { icon: 'checkmark', variant: 'primary' }, rejected: { icon: 'close', variant: 'ghost' },
    hide: { icon: 'eye-off-outline', variant: 'danger' }, handled: { variant: 'primary' }, dismissed: { variant: 'ghost' },
  };

  return (
    <View style={{ flex: 1 }}>
    <Screen
      refreshing={tab === 'history' ? history.isRefetching : q.isRefetching}
      onRefresh={() => { void (tab === 'history' ? history.refetch() : q.refetch()); }}
    >
      <P muted small>Nothing reaches students until you approve it. Every decision is written to the audit log.</P>
      <Button title="Add salary, resource or prerequisite" icon="add-circle-outline" variant="secondary" onPress={() => router.push('/cgu-add')} />
      <TabStrip<Tab>
        value={tab}
        onChange={setTab}
        accessibilityLabel="Review queues"
        tabs={[
          ...QUEUES.map((k) => ({ value: k as Tab, label: TAB_LABEL[k], count: data ? pendingRows(k).length : undefined, tone: k === 'reports' ? 'missing' as const : 'optional' as const })),
          { value: 'history' as Tab, label: TAB_LABEL.history },
        ]}
      />
      {tab !== 'history' && q.isLoading && <Loading />}
      {tab !== 'history' && q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
      {data && tab !== 'history' && rows.length === 0 && <Empty icon="checkmark-done-outline" title="Queue is empty" body="Nothing is waiting for review here." />}

      {tab !== 'history' && rows.map((r) => {
        const key = `${tab}:${s(r.id)}`;
        const busy = saving.has(key);
        const open = confirm?.key === key ? confirm.act : null;
        const reason = reasons[key] ?? '';
        const act = (a: Act) => queue({ key, kind: tab, id: Number(r.id), act: a, reason: reason.trim(), listingId: r.listing_id == null ? undefined : Number(r.listing_id) });
        return (
        <Card key={s(r.id)}>
          {tab === 'prerequisites' && <Prereq r={r} />}
          {tab === 'salaries' && <Salary r={r} />}
          {tab === 'resources' && <Resource r={r} />}
          {tab === 'reports' && <ReportRow r={r} />}
          {tab !== 'reports' && <Line k="Submitted by" v={r.submitted_by_name ?? r.suggested_by_name} />}
          <Pressable onPress={() => setTechnical((prev) => ({ ...prev, [key]: !prev[key] }))} accessibilityRole="button" accessibilityState={{ expanded: !!technical[key] }}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{technical[key] ? 'Hide' : 'Show'} technical details</Text>
          </Pressable>
          {technical[key] && <Text selectable style={{ color: colors.muted, fontSize: 11 }}>{tab === 'prerequisites' ? `${s(r.prerequisite_skill_uri)}\n${s(r.dependent_skill_uri)}\n${s(r.scope)}` : tab === 'salaries' ? `${s(r.occupation_uri)}\n${s(r.source_url)}` : tab === 'resources' ? `${s(r.skill_uri)}\n${s(r.url)}` : `Report #${s(r.id)} · listing ${s(r.listing_id)} · message ${s(r.message_id)}`}</Text>}

          {open ? (
            <View style={{ gap: 8, padding: 12, backgroundColor: colors.primarySoft, borderRadius: 12 }} accessibilityLabel="Confirm moderation decision">
              <Text style={{ color: colors.text, fontWeight: '700' }}>{explain(open, tab)}</Text>
              <Field label={needsReason(open) ? 'Reason (required)' : 'Reason (optional)'} value={reason} editable={!busy}
                onChangeText={(v) => setReasons((prev) => ({ ...prev, [key]: v.slice(0, 500) }))} maxLength={500} multiline />
              {errors[key] && <Text accessibilityLiveRegion="assertive" style={{ color: colors.missing, fontWeight: '600' }}>{errors[key]}</Text>}
              <Row>
                <Button small title="Confirm" loading={busy} disabled={busy || (needsReason(open) && !reason.trim())} onPress={() => act(open)} />
                <Button small title="Cancel" variant="ghost" disabled={busy} onPress={() => { setConfirm(null); setErrors(({ [key]: _, ...rest }) => rest); }} />
              </Row>
            </View>
          ) : (
            <Row style={{ flexWrap: 'wrap' }}>
              {actionsFor(r).map((a) => (
                <Button key={a} small title={LABEL[a]} icon={BTN[a].icon} variant={BTN[a].variant} disabled={busy}
                  onPress={() => setConfirm({ key, act: a })} style={tab !== 'reports' ? { flex: 1 } : undefined} />
              ))}
            </Row>
          )}
        </Card>
        );
      })}
      {tab === 'history' && (history.isLoading ? <Loading /> : history.error ? <ErrorBox error={history.error} onRetry={() => history.refetch()} /> :
        !history.data?.length ? <Empty icon="time-outline" title="No review decisions yet." /> :
        <Card style={{ paddingVertical: 4, gap: 0 }}>
          {history.data.map((item, i) => <HistoryItem key={item.id} item={item} first={i === 0} />)}
        </Card>)}
    </Screen>
    {snack && (
      <Snackbar key={snack.id} message={snack.message} actionLabel={snack.actionLabel} onAction={snack.onAction}
        onDismiss={() => setSnack((cur) => (cur?.id === snack.id ? null : cur))} />
    )}
    </View>
  );
}

const STATUS: Record<string, string> = { approved: 'Approved', rejected: 'Rejected', actioned: 'Actioned', dismissed: 'Dismissed', hidden: 'Hidden', hide: 'Hidden' };

/** "Approved · summary", then "reviewer · when · reason" in muted text. Read-only: no actions here. */
function HistoryItem({ item, first }: { item: ReviewHistoryRow; first: boolean }) {
  const status = STATUS[item.status] ?? (item.status ? item.status.charAt(0).toUpperCase() + item.status.slice(1) : 'Decided');
  const d = parseServerTime(item.created_at);
  const when = isNaN(d.getTime()) ? '' : `${dayLabel(d)} ${chatTime(d)}`;
  const meta = [item.reviewer_name, when, item.reason].filter(Boolean).join(' · ');
  const spoken = [`${status}: ${item.summary}`, item.reviewer_name && `by ${item.reviewer_name}`, fullTime(d), item.reason && `Reason: ${item.reason}`].filter(Boolean).join('. ');
  return (
    <View accessible accessibilityLabel={spoken}
      style={{ paddingVertical: 10, gap: 2, borderTopWidth: first ? 0 : 1, borderTopColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: 14 }}><Text style={{ fontWeight: '700' }}>{status}</Text> · {item.summary}</Text>
      {!!meta && <Text style={{ color: colors.muted, fontSize: 12 }}>{meta}</Text>}
    </View>
  );
}

function Line({ k, v }: { k: string; v: unknown }) {
  if (v === null || v === undefined || v === '') return null;
  return (
    <Text style={{ fontSize: 13, color: colors.text }}>
      <Text style={{ color: colors.muted }}>{k}: </Text>
      {s(v)}
    </Text>
  );
}

/** A stored link: only http(s) is tappable, and the destination host is always shown. */
function Link({ url, label = 'Open evidence' }: { url: unknown; label?: string }) {
  const raw = s(url).trim();
  if (!raw) return null;
  const host = linkHost(raw);
  if (!host) {
    // Show what was submitted so the reviewer can judge it, but never launch it.
    return (
      <Row style={{ flexWrap: 'wrap' }}>
        <Text selectable style={{ fontSize: 13, color: colors.text, flexShrink: 1 }}>{raw}</Text>
        <Badge tone="missing" label="invalid link" />
      </Row>
    );
  }
  return (
    <Text accessibilityRole="link" accessibilityHint={`Opens ${host} in your browser`}
      style={{ color: colors.primary, fontWeight: '600' }} onPress={() => openExternal(raw)}>
      {label}<Text style={{ color: colors.muted, fontWeight: '400' }}> · {host}</Text>
    </Text>
  );
}

function DemoTag({ r }: { r: DbRow }) {
  return r.is_demo ? <Badge tone="demo" label="DEMO" /> : null;
}

function hostname(url: unknown) {
  return linkHost(url) ?? s(url);
}

function Prereq({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>Learn-before link</Text><DemoTag r={r} /></Row>
      <Text style={{ color: colors.text, fontSize: 14 }}>Learn <Text style={{ fontWeight: '800' }}>{s(r.prerequisite_label) || 'Unknown skill'}</Text> before <Text style={{ fontWeight: '800' }}>{s(r.dependent_label) || 'Unknown skill'}</Text></Text>
      <Badge tone="optional" label={s(r.scope_label) || (r.scope === 'global' ? 'All careers' : 'Specific career')} />
      <Line k="Rationale" v={r.rationale} />
      <Line k="Evidence location" v={r.evidence_location} />
      <Link url={r.evidence_url} label="Open evidence" />
    </View>
  );
}

function Salary({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{s(r.job_title)}</Text><DemoTag r={r} /></Row>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
        {lkr(r.min_lkr as number | null)} – {lkr(r.max_lkr as number | null)} {s(r.period)}, {s(r.gross_or_net)}
      </Text>
      <Line k="Occupation" v={r.occupation_display_name ?? 'Unknown occupation'} />
      <Line k="Level" v={r.experience_level} />
      <Line k="Observed" v={r.observation_date} />
      <Line k="Location" v={r.location} />
      <Line k="Method" v={r.method} />
      <Link url={r.source_url} label={`Source: ${s(r.source_name)}`} />
    </View>
  );
}

function Resource({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.primary, flex: 1 }} accessibilityRole={linkHost(r.url) ? 'link' : undefined} onPress={linkHost(r.url) ? () => openExternal(r.url) : undefined}>{s(r.title)}</Text><DemoTag r={r} /></Row>
      <Line k="Website" v={hostname(r.url)} />
      <Line k="Provider" v={r.provider} />
      <Line k="Cost" v={r.cost_lkr == null ? 'Price not checked' : Number(r.cost_lkr) === 0 ? 'Free' : lkr(Number(r.cost_lkr))} />
      {r.is_local && <Badge tone="gold" label="Sri Lanka" />}
      <Line k="Page checked" v={r.page_checked} />
      <Line k="Skill" v={r.skill_label ?? 'Unknown skill'} />
      <Link url={r.url} label="Open resource" />
      <Line k="Suggester’s note" v={r.note} />
    </View>
  );
}

function ReportRow({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: '700', color: colors.text }}>{s(r.listing_title) || (r.listing_id !== null ? `Listing #${s(r.listing_id)}` : `Message #${s(r.message_id)}`)}</Text>
      <Line k="Tutor" v={r.tutor_public_name} />
      <P>{s(r.reason)}</P>
      {r.message_body ? <Text style={{ borderLeftWidth: 3, borderLeftColor: colors.border, paddingLeft: 10, color: colors.text, fontStyle: 'italic' }}>“{s(r.message_body)}”</Text> : null}
      <Line k="Reported" v={s(r.created_at).slice(0, 16).replace('T', ' ')} />
    </View>
  );
}
