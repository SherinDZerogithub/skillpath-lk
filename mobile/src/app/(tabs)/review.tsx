import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { ReviewKind } from '@/api/endpoints';
import type { ReviewStatus, Row as DbRow } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { lkr, shortUri } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Loading, P, Row, Screen, Segmented } from '@/ui/components';
import { colors } from '@/ui/theme';

type Tab = ReviewKind | 'reports';
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Career Guidance Unit: approve or reject career content and handle marketplace reports. */
export default function Review() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('prerequisites');
  const q = useQuery({ queryKey: ['cgu-queue'], queryFn: Api.reviewQueue, enabled: user?.role === 'cgu' });
  const decide = useMutation({
    mutationFn: (v: { kind: ReviewKind; id: number; status: ReviewStatus }) => Api.decide(v.kind, v.id, v.status),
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

  if (user?.role !== 'cgu') return <Screen><Empty icon="lock-closed-outline" title="CGU reviewers only" /></Screen>;
  const data = q.data;
  const count = (k: Tab) => data?.[k].length ?? 0;
  const rows: DbRow[] = data?.[tab] ?? [];

  const busy = (id: unknown) => (decide.isPending && decide.variables?.id === id) || (close.isPending && close.variables?.id === id);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <P muted small>Nothing reaches students until you approve it. Every decision is written to the audit log.</P>
      <Button title="Add salary, resource or prerequisite" icon="add-circle-outline" variant="secondary" onPress={() => router.push('/cgu-add')} />
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'prerequisites', label: `Prereqs ${count('prerequisites')}` },
          { value: 'salaries', label: `Salary ${count('salaries')}` },
          { value: 'resources', label: `Links ${count('resources')}` },
          { value: 'reports', label: `Reports ${count('reports')}` },
        ]}
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
      {(decide.error || close.error || hide.error) && <ErrorBox error={decide.error ?? close.error ?? hide.error} />}
      {data && rows.length === 0 && <Empty icon="checkmark-done-outline" title="Queue is empty" body="Nothing is waiting for review here." />}

      {rows.map((r) => (
        <Card key={s(r.id)} style={{ opacity: busy(r.id) ? 0.5 : 1 }}>
          {tab === 'prerequisites' && <Prereq r={r} />}
          {tab === 'salaries' && <Salary r={r} />}
          {tab === 'resources' && <Resource r={r} />}
          {tab === 'reports' && <ReportRow r={r} />}

          {tab !== 'reports' ? (
            <Row>
              <Button small title="Approve" icon="checkmark" onPress={() => decide.mutate({ kind: tab, id: Number(r.id), status: 'approved' })} style={{ flex: 1 }} />
              <Button small title="Reject" icon="close" variant="ghost" onPress={() => decide.mutate({ kind: tab, id: Number(r.id), status: 'rejected' })} style={{ flex: 1 }} />
            </Row>
          ) : (
            <Row style={{ flexWrap: 'wrap' }}>
              {r.listing_id !== null && (
                <Button small title="Hide listing" variant="danger" icon="eye-off-outline" onPress={() => hide.mutate(Number(r.listing_id))} />
              )}
              <Button small title="Actioned" icon="checkmark" onPress={() => close.mutate({ id: Number(r.id), outcome: 'actioned' })} />
              <Button small title="Dismiss" variant="ghost" onPress={() => close.mutate({ id: Number(r.id), outcome: 'dismissed' })} />
            </Row>
          )}
        </Card>
      ))}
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
  return r.is_demo ? <Badge tone="demo" label="demo" /> : null;
}

function Prereq({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>Learn-before link</Text><DemoTag r={r} /></Row>
      <Line k="Learn first" v={shortUri(s(r.prerequisite_skill_uri))} />
      <Line k="Then" v={shortUri(s(r.dependent_skill_uri))} />
      <Line k="Scope" v={r.scope === 'global' ? 'All careers' : shortUri(s(r.scope))} />
      <Line k="Rationale" v={r.rationale} />
      <Line k="Where in the evidence" v={r.evidence_location} />
      <Link url={r.evidence_url} />
    </View>
  );
}

function Salary({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{s(r.job_title)}</Text><DemoTag r={r} /></Row>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>
        {lkr(r.min_lkr as number | null)} – {lkr(r.max_lkr as number | null)} / {s(r.period)} ({s(r.gross_or_net)})
      </Text>
      <Line k="Level" v={r.experience_level} />
      <Line k="Observed" v={r.observation_date} />
      <Line k="Location" v={r.location} />
      <Line k="Source" v={`${s(r.source_name)} (${s(r.method)})`} />
      <Link url={r.source_url} label="Open source" />
    </View>
  );
}

function Resource({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Row><Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{s(r.title)}</Text><DemoTag r={r} /></Row>
      <Line k="Provider" v={r.provider} />
      <Line k="Cost" v={r.cost_lkr ? lkr(r.cost_lkr as number) : 'Free'} />
      <Line k="Sri Lankan provider" v={r.is_local ? 'Yes' : 'No'} />
      <Line k="Page checked" v={r.page_checked} />
      <Line k="Skill" v={shortUri(s(r.skill_uri))} />
      <Link url={r.url} label="Open resource" />
    </View>
  );
}

function ReportRow({ r }: { r: DbRow }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: '700', color: colors.text }}>{r.listing_id !== null ? `Listing #${s(r.listing_id)}` : `Message #${s(r.message_id)}`}</Text>
      <P>{s(r.reason)}</P>
      <Line k="Reported" v={s(r.created_at).slice(0, 16).replace('T', ' ')} />
    </View>
  );
}
