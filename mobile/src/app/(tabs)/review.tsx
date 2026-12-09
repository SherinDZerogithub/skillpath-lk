import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import { useEffect, useRef, useState } from 'react';

import * as Api from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { ReviewKind } from '@/api/endpoints';
import type { ReviewStatus, Row as DbRow } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { lkr } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Loading, P, Row, Screen, Segmented } from '@/ui/components';
import { colors } from '@/ui/theme';

type Tab = ReviewKind | 'reports' | 'history';
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Career Guidance Unit: approve or reject career content and handle marketplace reports. */
export default function Review() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('prerequisites');
  const q = useQuery({ queryKey: ['cgu-queue'], queryFn: Api.reviewQueue, enabled: user?.role === 'cgu' });
  const history = useQuery({ queryKey: ['cgu-history'], queryFn: () => Api.reviewHistory(50), enabled: user?.role === 'cgu' });
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [technical, setTechnical] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<{ key: string; kind: ReviewKind | 'reports'; id: number; action: 'approved' | 'rejected' | 'hidden'; listingId?: number } | null>(null);
  const [queued, setQueued] = useState<{ key: string; label: string } | null>(null);
  const [hiddenCards, setHiddenCards] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, { kind: ReviewKind | 'reports'; id: number; status?: 'approved' | 'rejected'; reason: string; listingId?: number; dismissed?: boolean }>());
  const decide = useMutation({
    mutationFn: (v: { kind: ReviewKind; id: number; status: ReviewStatus; reason?: string }) => Api.decide(v.kind, v.id, v.status, v.reason),
    onSuccess: () => qc.invalidateQueries(),
  });
  const close = useMutation({
    mutationFn: (v: { id: number; outcome: 'actioned' | 'dismissed' }) => Api.closeReport(v.id, v.outcome),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cgu-queue'] }),
  });
  const hide = useMutation({
    mutationFn: (id: number) => Api.hideListing(id),
    onSuccess: () => qc.invalidateQueries(),
  });
  const enqueue = (action: { kind: ReviewKind | 'reports'; id: number; status?: 'approved' | 'rejected'; reason: string; listingId?: number; dismissed?: boolean }) => {
    const key = `${action.kind}:${action.id}`;
    pending.current.set(key, action);
    setHiddenCards((v) => [...v, key]);
    setQueued({ key, label: action.status ? `${action.status} decision` : 'Hide listing' });
    const timer = setTimeout(() => {
      pending.current.delete(key); timers.current.delete(key); setQueued(null);
      void (async () => {
        try {
          if (action.status) await Api.decide(action.kind as ReviewKind, action.id, action.status, action.reason || undefined);
          else if (action.dismissed) await Api.closeReport(action.id, 'dismissed');
          else { if (action.listingId == null) throw new Error('No listing is available to hide.'); await Api.hideListing(action.listingId, action.reason); await Api.closeReport(action.id, 'actioned'); }
          await qc.invalidateQueries({ queryKey: ['cgu-queue'] });
          } catch (e) {
          setHiddenCards((v) => v.filter((x) => x !== key));
          if (e instanceof ApiError && e.status === 409) { await qc.invalidateQueries({ queryKey: ['cgu-queue'] }); setQueued({ key: 'notice', label: 'Someone else decided this item. Queue refreshed.' }); }
          else setQueued({ key: 'notice', label: e instanceof ApiError && e.status === 403 ? e.message : (e as Error).message });
        }
      })();
    }, 7000);
    timers.current.set(key, timer);
  };
  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    pending.current.forEach((action) => {
      if (action.status) void Api.decide(action.kind as ReviewKind, action.id, action.status, action.reason || undefined);
      else if (action.dismissed) void Api.closeReport(action.id, 'dismissed');
      else if (action.listingId != null) void Api.hideListing(action.listingId, action.reason).then(() => Api.closeReport(action.id, 'actioned'));
    });
  }, []);

  if (user?.role !== 'cgu') return <Screen><Empty icon="lock-closed-outline" title="CGU reviewers only" /></Screen>;
  const data = q.data;
  const count = (k: Tab) => k === 'history' ? history.data?.length ?? 0 : data?.[k].length ?? 0;
  const rows: DbRow[] = tab === 'history' ? [] : data?.[tab] ?? [];

  const busy = (id: unknown) => (decide.isPending && decide.variables?.id === id) || (close.isPending && close.variables?.id === id);
  const confirmDecision = (kind: ReviewKind, id: number, status: 'approved' | 'rejected') => setConfirm({ key: `${kind}:${id}`, kind, id, action: status });

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <P muted small>Nothing reaches students until you approve it. Every decision is written to the audit log.</P>
      <Button title="Add salary, resource or prerequisite" icon="add-circle-outline" variant="secondary" onPress={() => router.push('/cgu-add')} />
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'prerequisites', label: `Prerequisites ${count('prerequisites')}` },
          { value: 'salaries', label: `Salaries ${count('salaries')}` },
          { value: 'resources', label: `Resources ${count('resources')}` },
          { value: 'reports', label: `Reports ${count('reports')}` },
          { value: 'history', label: 'Recent decisions' },
        ]}
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
      {(decide.error || close.error || hide.error) && <ErrorBox error={decide.error ?? close.error ?? hide.error} />}
      {data && rows.length === 0 && <Empty icon="checkmark-done-outline" title="Queue is empty" body="Nothing is waiting for review here." />}

      {rows.filter((r) => !hiddenCards.includes(`${tab}:${r.id}`)).map((r) => (
        <Card key={s(r.id)} style={{ opacity: busy(r.id) ? 0.5 : 1 }}>
          {tab === 'prerequisites' && <Prereq r={r} />}
          {tab === 'salaries' && <Salary r={r} />}
          {tab === 'resources' && <Resource r={r} />}
          {tab === 'reports' && <ReportRow r={r} />}
          {tab !== 'reports' && <Line k="Submitted by" v={r.submitted_by_name ?? r.suggested_by_name} />}
          <Pressable onPress={() => setTechnical((prev) => ({ ...prev, [s(r.id)]: !prev[s(r.id)] }))} accessibilityRole="button" accessibilityState={{ expanded: !!technical[s(r.id)] }}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{technical[s(r.id)] ? 'Hide' : 'Show'} technical details</Text>
          </Pressable>
          {technical[s(r.id)] && <Text selectable style={{ color: colors.muted, fontSize: 11 }}>{tab === 'prerequisites' ? `${s(r.prerequisite_skill_uri)}\n${s(r.dependent_skill_uri)}\n${s(r.scope)}` : tab === 'salaries' ? `${s(r.occupation_uri)}\n${s(r.source_url)}` : tab === 'resources' ? `${s(r.skill_uri)}\n${s(r.url)}` : `Report #${s(r.id)} · listing ${s(r.listing_id)} · message ${s(r.message_id)}`}</Text>}

          {confirm?.key === `${tab}:${r.id}` ? <View style={{ gap: 8, padding: 12, backgroundColor: colors.primarySoft, borderRadius: 12 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{confirm.action === 'approved' ? `Approving makes this ${tab === 'salaries' ? 'salary visible on its career page for all students.' : tab === 'resources' ? 'learning resource available to students.' : 'prerequisite visible to students.'}` : confirm.action === 'rejected' ? 'Rejecting removes this submission from the review queue.' : 'Hiding removes this listing from the marketplace for all students.'}</Text>
            <TextInput value={reasons[`${tab}:${r.id}`] ?? ''} onChangeText={(value) => setReasons((prev) => ({ ...prev, [`${tab}:${r.id}`]: value.slice(0, 500) }))}
              placeholder={confirm.action === 'rejected' || confirm.action === 'hidden' ? 'Reason (required)' : 'Reason (optional)'} placeholderTextColor={colors.muted} maxLength={500} multiline
              style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 10, backgroundColor: colors.card }} />
            <Row><Button small title="Confirm" disabled={(confirm.action === 'rejected' || confirm.action === 'hidden') && (!reasons[`${tab}:${r.id}`]?.trim() || (confirm.action === 'hidden' && confirm.listingId == null))} onPress={() => { const action = confirm.action; setConfirm(null); enqueue({ kind: tab as ReviewKind | 'reports', id: Number(r.id), status: action === 'approved' || action === 'rejected' ? action : undefined, reason: reasons[`${tab}:${r.id}`]?.trim() ?? '', listingId: action === 'hidden' ? confirm.listingId : undefined }); }} /><Button small title="Cancel" variant="ghost" onPress={() => setConfirm(null)} /></Row>
          </View> : <Row style={{ flexWrap: 'wrap' }}>
            {tab !== 'reports' && tab !== 'history' ? <><Button small title="Approve" icon="checkmark" disabled={decide.isPending} onPress={() => confirmDecision(tab, Number(r.id), 'approved')} style={{ flex: 1 }} /><Button small title="Reject" icon="close" variant="ghost" disabled={decide.isPending} onPress={() => confirmDecision(tab, Number(r.id), 'rejected')} style={{ flex: 1 }} /></> : null}
            <Row style={{ flexWrap: 'wrap' }}>
              {tab === 'reports' ? <>
                <Button small title="Hide listing" variant="danger" icon="eye-off-outline" onPress={() => setConfirm({ key: `reports:${r.id}`, kind: 'reports', id: Number(r.id), action: 'hidden', listingId: r.listing_id == null ? undefined : Number(r.listing_id) })} />
                <Button small title="No action needed" variant="ghost" onPress={() => enqueue({ kind: 'reports', id: Number(r.id), reason: '', dismissed: true })} />
              </> : null}
            </Row>
          </Row>}
        </Card>
      ))}
      {tab === 'history' && (history.isLoading ? <Loading /> : history.error ? <ErrorBox error={history.error} onRetry={() => history.refetch()} /> :
        (history.data ?? []).map((item) => <Card key={item.id}>
          <Text style={{ fontWeight: '700', color: colors.text }}>{item.status.toUpperCase()} · {item.summary}</Text>
          <Line k="Reviewer" v={item.reviewer_name} /><Line k="When" v={item.created_at} /><Line k="Reason" v={item.reason} />
        </Card>))}
      {queued && <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.text, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: '#fff', flex: 1 }}>{queued.key === 'notice' ? queued.label : `${queued.label} queued. Still sending in 7 seconds.`}</Text>{queued.key !== 'notice' && <Button small title="Undo" variant="secondary" onPress={() => { const timer = timers.current.get(queued.key); if (timer) clearTimeout(timer); timers.current.delete(queued.key); pending.current.delete(queued.key); setHiddenCards((v) => v.filter((x) => x !== queued.key)); setQueued(null); }} />}</View>}
    </Screen>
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

function Link({ url, label = 'Open evidence' }: { url: unknown; label?: string }) {
  if (!url) return null;
  return <Text style={{ color: colors.primary, fontWeight: '600' }} onPress={() => Linking.openURL(s(url))}>{label}</Text>;
}

function DemoTag({ r }: { r: DbRow }) {
  return r.is_demo ? <Badge tone="demo" label="DEMO" /> : null;
}

function hostname(url: unknown) {
  try { return new URL(s(url)).hostname; } catch { return s(url); }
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
      <Row><Text style={{ fontWeight: '700', color: colors.primary, flex: 1 }} onPress={() => r.url && Linking.openURL(s(r.url))}>{s(r.title)}</Text><DemoTag r={r} /></Row>
      <Line k="Website" v={hostname(r.url)} />
      <Line k="Provider" v={r.provider} />
      <Line k="Cost" v={r.cost_lkr == null ? 'Free' : lkr(r.cost_lkr as number)} />
      {r.is_local && <Badge tone="have" label="Sri Lanka" />}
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
