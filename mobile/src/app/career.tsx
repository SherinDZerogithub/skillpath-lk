import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { MilestoneStatus, RoadmapSkill, Skill } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { lkr, pct } from '@/lib/format';
import {
  Badge, Button, Card, Checkbox, Chip, Empty, ErrorBox, H2, Loading, P, Progress, Row, Screen, Segmented, Tone,
} from '@/ui/components';
import { colors } from '@/ui/theme';

type Tab = 'roadmap' | 'gap' | 'salary';

export default function CareerScreen() {
  const { uri } = useLocalSearchParams<{ uri: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>(user?.role === 'student' ? 'roadmap' : 'salary');
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const career = careers.data?.find((c) => c.uri === uri);
  const isTarget = profile.data?.target_occupation_uri === uri;

  const setTarget = useMutation({
    mutationFn: () => Api.updateProfile({ target_occupation_uri: uri }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });

  return (
    <Screen>
      <Stack.Screen options={{ title: career?.display_name ?? 'Career' }} />
      <Card>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{career?.display_name ?? '…'}</Text>
        <P muted small>ESCO occupation: {career?.label}</P>
        {isTarget ? (
          <Badge tone="missing" label="This is your target career" />
        ) : (
          <Button title="Make this my target" icon="flag-outline" variant="secondary" onPress={() => setTarget.mutate()} loading={setTarget.isPending} />
        )}
        {setTarget.error && <ErrorBox error={setTarget.error} />}
      </Card>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[{ value: 'roadmap', label: 'Roadmap' }, { value: 'gap', label: 'Skill gap' }, { value: 'salary', label: 'Salary' }]}
      />
      {tab === 'roadmap' && <RoadmapView uri={uri} />}
      {tab === 'gap' && <GapView uri={uri} />}
      {tab === 'salary' && <SalaryView uri={uri} />}
    </Screen>
  );
}

const MS: { value: MilestoneStatus; label: string; tone: Tone }[] = [
  { value: 'not_started', label: 'To do', tone: 'optional' },
  { value: 'in_progress', label: 'Learning', tone: 'progress' },
  { value: 'completed', label: 'Done', tone: 'have' },
];

function RoadmapView({ uri }: { uri: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [optional, setOptional] = useState(false);
  const rm = useQuery({ queryKey: ['roadmap', uri, optional], queryFn: () => Api.roadmap(uri, optional) });
  const ms = useQuery({ queryKey: ['milestones', uri], queryFn: () => Api.getMilestones(uri) });
  const set = useMutation({
    mutationFn: (v: { skill: string; status: MilestoneStatus }) => Api.setMilestone(uri, v.skill, v.status),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['milestones', uri] });
      // "Done" adds the skill to the profile, so gap, roadmap and comparisons change.
      if (v.status === 'completed') qc.invalidateQueries();
    },
  });

  if (rm.isLoading) return <Loading label="Building your roadmap…" />;
  if (rm.error) return <ErrorBox error={rm.error} onRetry={() => rm.refetch()} />;
  const data = rm.data!;
  const total = data.steps.reduce((n, s) => n + s.length, 0);

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Essential coverage</H2>
          <P style={{ fontWeight: '800', color: colors.primary }}>{pct(data.essential_coverage)}</P>
        </Row>
        <Progress value={data.essential_coverage} color={colors.primary} />
        <P muted small>
          {total} skill{total === 1 ? '' : 's'} to learn in {data.steps.length} stage{data.steps.length === 1 ? '' : 's'}.{' '}
          {data.ordered_by_prerequisites
            ? 'Stages follow CGU-approved “learn before” links.'
            : 'No approved prerequisite links apply yet, so all skills are in one stage.'}
        </P>
        <Checkbox checked={optional} onPress={() => setOptional(!optional)} label="Include optional skills" />
      </Card>
      {set.error && <ErrorBox error={set.error} />}
      {total === 0 && <Empty icon="trophy-outline" title="Nothing left to learn here" body="You have every skill this roadmap needs." />}
      {data.steps.map((step, i) => (
        <View key={i} style={{ gap: 8 }}>
          <Row>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>{i + 1}</Text>
            </View>
            <H2>Stage {i + 1}</H2>
          </Row>
          {step.map((s) => (
            <MilestoneCard key={s.uri} skill={s} status={ms.data?.[s.uri] ?? 'not_started'} onSet={(status) => set.mutate({ skill: s.uri, status })} busy={set.isPending && set.variables?.skill === s.uri}
              onSuggest={user ? () => router.push({ pathname: '/suggest-resource', params: { uri: s.uri, label: s.label } } as unknown as Href) : undefined} />
          ))}
        </View>
      ))}
    </View>
  );
}

function MilestoneCard({ skill, status, onSet, busy, onSuggest }: { skill: RoadmapSkill; status: MilestoneStatus; onSet: (s: MilestoneStatus) => void; busy: boolean; onSuggest?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ borderLeftWidth: 4, borderLeftColor: status === 'completed' ? colors.have : status === 'in_progress' ? colors.progress : colors.missing }}>
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: colors.text }}>{skill.label}</Text>
        {skill.resources.length > 0 && <Badge tone="gold" label={`${skill.resources.length} resource${skill.resources.length === 1 ? '' : 's'}`} />}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      <Row style={{ flexWrap: 'wrap', opacity: busy ? 0.5 : 1 }}>
        {MS.map((m) => (
          <Chip key={m.value} label={m.label} tone={status === m.value ? m.tone : undefined} onPress={() => status !== m.value && onSet(m.value)} />
        ))}
      </Row>
      {open && (
        <View style={{ gap: 8 }}>
          {skill.resources.length === 0 && <P muted small>No CGU-approved learning resource for this skill yet.</P>}
          {skill.resources.length === 0 && onSuggest && <Button small title="Suggest a resource" variant="secondary" icon="add-circle-outline" onPress={onSuggest} />}
          {skill.resources.map((r) => (
            <Pressable key={r.url} onPress={() => Linking.openURL(r.url)} style={{ backgroundColor: colors.bg, padding: 10, borderRadius: 8, gap: 4 }}>
              <Text style={{ fontWeight: '600', color: colors.primary }}>{r.title}</Text>
              <Row style={{ flexWrap: 'wrap' }}>
                <P small muted>{r.provider}</P>
                {r.is_local && <Badge tone="gold" label="Sri Lankan" />}
                <Badge tone={r.cost_lkr ? 'optional' : 'have'} label={r.cost_lkr ? lkr(r.cost_lkr) : 'Free'} />
              </Row>
            </Pressable>
          ))}
        </View>
      )}
    </Card>
  );
}

function SkillChips({ title, skills, tone, empty }: { title: string; skills: Skill[]; tone: Tone; empty: string }) {
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>{title}</H2>
        <Badge tone={tone} label={String(skills.length)} />
      </Row>
      {skills.length === 0 ? <P muted small>{empty}</P> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {skills.map((s) => <Chip key={s.uri} label={s.label} tone={tone} />)}
        </View>
      )}
    </Card>
  );
}

function GapView({ uri }: { uri: string }) {
  const [showOptional, setShowOptional] = useState(false);
  const g = useQuery({ queryKey: ['gap', uri], queryFn: () => Api.gap(uri) });
  if (g.isLoading) return <Loading />;
  if (g.error) return <ErrorBox error={g.error} onRetry={() => g.refetch()} />;
  const d = g.data!;
  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Essential skills covered</H2>
          <P style={{ fontWeight: '800', color: colors.have }}>{pct(d.essential_coverage)}</P>
        </Row>
        <Progress value={d.essential_coverage} />
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge tone="have" label="green = you have it" />
          <Badge tone="missing" label="red = essential, missing" />
          <Badge tone="optional" label="grey = optional" />
        </Row>
      </Card>
      <SkillChips title="Essential — missing" skills={d.missing_essential} tone="missing" empty="None. Great work!" />
      <SkillChips title="Essential — you have" skills={d.have_essential} tone="have" empty="Confirm skills from GitHub, LinkedIn or certificates to fill this." />
      <Button title={showOptional ? 'Hide optional skills' : `Show optional skills (${d.missing_optional.length + d.have_optional.length})`} variant="ghost" onPress={() => setShowOptional(!showOptional)} />
      {showOptional && (
        <>
          <SkillChips title="Optional — you have" skills={d.have_optional} tone="have" empty="—" />
          <SkillChips title="Optional — missing" skills={d.missing_optional} tone="optional" empty="—" />
        </>
      )}
    </View>
  );
}

const LEVEL: Record<string, string> = { entry: 'Entry level', mid: 'Mid level', senior: 'Senior' };

function SalaryView({ uri }: { uri: string }) {
  const s = useQuery({ queryKey: ['salary', uri], queryFn: () => Api.salary(uri) });
  const [sourcesOpen, setSourcesOpen] = useState(false);
  if (s.isLoading) return <Loading />;
  if (s.error) return <ErrorBox error={s.error} onRetry={() => s.refetch()} />;
  const rows = [...(s.data ?? [])].sort((a, b) => ['entry', 'mid', 'senior'].indexOf(a.experience_level) - ['entry', 'mid', 'senior'].indexOf(b.experience_level));
  const shown = rows.filter((row) => row.sufficient);
  const includesDemo = shown.some((row) => row.includes_demo);
  if (!rows.length) return <Empty icon="cash-outline" title="Not enough verified salary evidence for this role yet" body="Salary figures appear when there is enough approved evidence to show a level." />;
  const periods = new Set(shown.map((row) => row.period));
  const payTypes = new Set(shown.map((row) => row.gross_or_net));
  const periodLabel = (value: string) => value === 'month' ? 'Monthly' : value === 'year' ? 'Yearly' : value === 'mixed' ? 'Mixed period' : value;
  const payLabel = (value: string) => value === 'net' ? 'take-home' : value;
  const period = periods.size === 1 ? periodLabel(shown[0].period) : 'Mixed period';
  const payType = payTypes.size === 1 ? payLabel(shown[0].gross_or_net) : 'mixed';
  const observations = shown.reduce((sum, row) => sum + (includesDemo ? row.observations : row.real_observations), 0);
  const latest = shown.map((row) => row.latest_observation).filter((value): value is string => !!value).sort().at(-1);
  const latestDate = latest ? new Date(`${latest}T00:00:00`) : null;
  const latestLabel = latestDate ? new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }).format(latestDate) : null;
  const staleBoundary = new Date();
  staleBoundary.setMonth(staleBoundary.getMonth() - 18);
  const stale = !!latestDate && latestDate < staleBoundary;
  const sources = [...new Set(shown.flatMap((row) => row.sources))].sort();
  return (
    <View style={{ gap: 12 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <H2>{(shown.length ? shown : rows).some((row) => row.period !== 'month') ? 'Salary in Sri Lanka' : 'Monthly salary in Sri Lanka'}</H2>
        {shown.length > 0 && (includesDemo
          ? <Badge tone="demo" label="Demo figures, not real" />
          : <View accessibilityLabel="Verified by the CGU" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, backgroundColor: colors.haveSoft, paddingHorizontal: 9, paddingVertical: 5 }}>
              <Ionicons name="checkmark-circle" size={14} color={colors.have} /><Text style={{ color: colors.have, fontSize: 11, fontWeight: '700' }}>Verified by the CGU</Text>
            </View>)}
      </Row>
      <P muted small>LKR median salary ranges from approved observations.</P>
      {rows.map((r) => (
        <Card key={r.experience_level}>
          <H2>{LEVEL[r.experience_level] ?? r.experience_level}</H2>
          {r.sufficient ? (
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>
              {lkr(r.median_min_lkr)} – {lkr(r.median_max_lkr)}
            </Text>
          ) : (
            <P muted>Not enough verified salary evidence for this level yet.</P>
          )}
        </Card>
      ))}
      {shown.length > 0 && <>
        <P small muted>{period}, {payType}. Median of {observations} source{observations === 1 ? '' : 's'} reviewed by the CGU.{latestLabel ? ` Latest from ${latestLabel}${stale ? ' · may be out of date' : ''}.` : ''}</P>
        {sources.length > 0 && <View style={{ gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: sourcesOpen }} onPress={() => setSourcesOpen((open) => !open)} hitSlop={8}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' }}>Sources</Text>
          </Pressable>
          {sourcesOpen && <P small muted>{sources.join(', ')}</P>}
        </View>}
      </>}
    </View>
  );
}
