import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import type { Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { MilestoneStatus, RoadmapSkill, SalarySummary, Skill } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { lkr, pct } from '@/lib/format';
import { linkHost, openExternal } from '@/lib/openLink';
import {
  Badge, Button, Card, Checkbox, Chip, Empty, ErrorBox, H2, Loading, P, Progress, Row, Screen, Segmented, Snackbar, Tone,
} from '@/ui/components';
import { colors } from '@/ui/theme';

type Tab = 'roadmap' | 'gap' | 'job' | 'salary';
type Snack = { id: number; message: string; actionLabel?: string; onAction?: () => void };
type ShowSnack = (s: Omit<Snack, 'id'>) => void;

export default function CareerScreen() {
  // skill: open the Roadmap tab with that skill's card expanded (from Home "Learn next").
  // optional: start the roadmap with optional skills included.
  const { uri, skill, optional } = useLocalSearchParams<{ uri: string; skill?: string; optional?: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [tab, setTab] = useState<Tab>(user?.role === 'student' || skill || optional ? 'roadmap' : 'salary');
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const career = careers.data?.find((c) => c.uri === uri);
  const isTarget = profile.data?.target_occupation_uri === uri;
  const [snack, setSnack] = useState<Snack | null>(null);
  const showSnack: ShowSnack = (s) => setSnack({ ...s, id: Date.now() });

  const setTarget = useMutation({
    mutationFn: () => Api.updateProfile({ target_occupation_uri: uri }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });

  return (
    <View style={{ flex: 1 }}>
      <Screen scrollRef={scrollRef}>
        <Stack.Screen options={{ title: career?.display_name ?? 'Career' }} />
        <Card>
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{career?.display_name ?? '…'}</Text>
          <P muted small>ESCO occupation: {career?.label}</P>
          {isTarget ? (
            <Badge tone="goal" label="This is your goal" />
          ) : (
            <Button title="Make this my goal" icon="flag-outline" variant="secondary" onPress={() => setTarget.mutate()} loading={setTarget.isPending} />
          )}
          {setTarget.error && <ErrorBox error={setTarget.error} />}
        </Card>
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[{ value: 'roadmap', label: 'Roadmap' }, { value: 'gap', label: 'Skill gap' }, { value: 'job', label: 'The job' }, { value: 'salary', label: 'Salary' }]}
        />
        {tab === 'roadmap' && (
          <RoadmapView uri={uri} onSnack={showSnack} focusSkill={skill} initialOptional={!!optional} scrollRef={scrollRef} />
        )}
        {tab === 'gap' && <GapView uri={uri} />}
        {tab === 'job' && <JobView uri={uri} />}
        {tab === 'salary' && <><SalaryView uri={uri} /><BenchmarkCard /></>}
      </Screen>
      {snack && (
        <Snackbar key={snack.id} message={snack.message} actionLabel={snack.actionLabel} onAction={snack.onAction}
          onDismiss={() => setSnack((cur) => (cur?.id === snack.id ? null : cur))} />
      )}
    </View>
  );
}

const MS: { value: MilestoneStatus; label: string; tone: Tone }[] = [
  { value: 'not_started', label: 'To do', tone: 'optional' },
  { value: 'in_progress', label: 'Learning', tone: 'progress' },
  { value: 'completed', label: 'Done', tone: 'gold' },
];

const DONE_MSG = "It'll be added to My skills as self-reported and count toward your career match. You can undo it any time.";
const NO_NAME = 'Skill (name unavailable)';
type Milestones = Record<string, MilestoneStatus>;

function RoadmapView({ uri, onSnack, focusSkill, initialOptional, scrollRef }: {
  uri: string; onSnack: ShowSnack;
  /** Skill to expand, scroll to and briefly highlight once the roadmap has loaded. */
  focusSkill?: string; initialOptional?: boolean; scrollRef: RefObject<ScrollViewInstance | null>;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [optional, setOptional] = useState(!!initialOptional);
  const [openSkill, setOpenSkill] = useState<string | null>(focusSkill ?? null);
  const [highlight, setHighlight] = useState<string | null>(null);
  // A card's onLayout y is relative to its stage, and a stage's to this view, so keep all three and add them up.
  const pendingScroll = useRef<string | null>(focusSkill ?? null);
  const layout = useRef({ root: undefined as number | undefined, stages: {} as Record<number, number>, cards: {} as Record<string, { stage: number; y: number }> });
  const tryScroll = () => {
    const target = pendingScroll.current;
    const card = target ? layout.current.cards[target] : undefined;
    const stageY = card ? layout.current.stages[card.stage] : undefined;
    const rootY = layout.current.root;
    if (!target || !card || stageY === undefined || rootY === undefined) return;
    pendingScroll.current = null;
    scrollRef.current?.scrollTo({ y: Math.max(0, rootY + stageY + card.y - 12), animated: true });
    setHighlight(target);
  };
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 1800);
    return () => clearTimeout(t);
  }, [highlight]);
  const rm = useQuery({ queryKey: ['roadmap', uri, optional], queryFn: () => Api.roadmap(uri, optional) });
  const msKey = ['milestones', uri];
  const ms = useQuery({ queryKey: msKey, queryFn: () => Api.getMilestones(uri) });
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const [doneOpen, setDoneOpen] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  // One request per skill at a time. The ref is the source of truth (no stale closures between quick taps);
  // the state copy only triggers re-renders.
  const savingRef = useRef(new Set<string>());
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const markSaving = (skill: string, on: boolean) => {
    if (on) savingRef.current.add(skill); else savingRef.current.delete(skill);
    setSaving(new Set(savingRef.current));
  };

  async function save(skill: string, label: string, status: MilestoneStatus) {
    if (savingRef.current.has(skill)) return;
    const before = qc.getQueryData<Milestones>(msKey)?.[skill] ?? 'not_started';
    if (before === status) return;
    markSaving(skill, true);
    setSaveError(null);
    await qc.cancelQueries({ queryKey: msKey });
    qc.setQueryData<Milestones>(msKey, (m) => ({ ...(m ?? {}), [skill]: status })); // feels instant; the server confirms below
    try {
      await Api.setMilestone(uri, skill, status);
      // Same keys Home reads, so it's up to date when the student goes back.
      qc.invalidateQueries({ queryKey: msKey });
      qc.invalidateQueries({ queryKey: ['roadmap', uri] });
      qc.invalidateQueries({ queryKey: ['compare'] });
      // "Done" (and leaving Done) also changes the profile's skills, so My skills, the level and every gap change.
      if (status === 'completed' || before === 'completed') {
        qc.invalidateQueries({ queryKey: ['profile'] });
        qc.invalidateQueries({ queryKey: ['gap'] });
        qc.invalidateQueries({ queryKey: ['careers'] });
      }
      if (status === 'completed') {
        onSnack({ message: `${label} marked done`, actionLabel: 'Undo', onAction: () => { void save(skill, label, before); } });
      }
    } catch (e) {
      qc.setQueryData<Milestones>(msKey, (m) => ({ ...(m ?? {}), [skill]: before }));
      setSaveError(e);
    } finally {
      markSaving(skill, false);
    }
  }

  function request(skill: string, label: string, status: MilestoneStatus) {
    if (savingRef.current.has(skill)) return;
    if (status !== 'completed') { void save(skill, label, status); return; }
    Alert.alert(`Mark ${label} as done?`, DONE_MSG, [
      { text: 'Not yet', style: 'cancel' },
      { text: "Yes, I've learned it", onPress: () => { void save(skill, label, 'completed'); } },
    ], { cancelable: true });
  }

  if (rm.isLoading) return <Loading label="Building your roadmap…" />;
  if (rm.error) return <ErrorBox error={rm.error} onRetry={() => rm.refetch()} />;
  const data = rm.data!;
  const total = data.steps.reduce((n, s) => n + s.length, 0);
  const inRoadmap = new Set(data.steps.flat().map((s) => s.uri));
  const labels = new Map((profile.data?.skills ?? []).map((s) => [s.skill_uri, s.label]));
  const done = Object.entries(ms.data ?? {})
    .filter(([u, st]) => st === 'completed' && !inRoadmap.has(u))
    .map(([u]) => ({ uri: u, label: labels.get(u) ?? NO_NAME }));

  return (
    <View style={{ gap: 12 }} onLayout={(e) => { layout.current.root = e.nativeEvent.layout.y; tryScroll(); }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Essential coverage</H2>
          <P style={{ fontWeight: '800', color: colors.primary }}>{pct(data.essential_coverage)}</P>
        </Row>
        <Progress value={data.essential_coverage} color={colors.primary} />
        <P muted small>
          {total} skill{total === 1 ? '' : 's'} to learn in {data.steps.length} stage{data.steps.length === 1 ? '' : 's'}.{' '}
          {data.ordered_by_prerequisites
            ? 'Stages follow “learn before” links approved by the Career Guidance Unit.'
            : 'None of these skills depend on each other, so you can learn them in any order.'}
        </P>
        <Checkbox checked={optional} onPress={() => setOptional(!optional)} label="Include optional skills" />
      </Card>
      {!!saveError && <ErrorBox error={saveError} />}
      {total === 0 && <Empty icon="trophy-outline" title="Nothing left to learn here" body="You have every skill this roadmap needs." />}
      {data.steps.map((step, i) => (
        <View key={i} style={{ gap: 8 }} onLayout={(e) => { layout.current.stages[i] = e.nativeEvent.layout.y; tryScroll(); }}>
          <Row>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.onPrimary, fontWeight: '800' }}>{i + 1}</Text>
            </View>
            <H2>Stage {i + 1}</H2>
          </Row>
          {step.map((s) => (
            <View key={s.uri} onLayout={(e) => { layout.current.cards[s.uri] = { stage: i, y: e.nativeEvent.layout.y }; tryScroll(); }}>
              <MilestoneCard skill={s} status={ms.data?.[s.uri] ?? 'not_started'} onSet={(status) => request(s.uri, s.label, status)} busy={saving.has(s.uri)}
                open={openSkill === s.uri} onToggle={() => setOpenSkill((cur) => (cur === s.uri ? null : s.uri))} highlight={highlight === s.uri}
                onSuggest={user ? () => router.push({ pathname: '/suggest-resource', params: { uri: s.uri, label: s.label } } as unknown as Href) : undefined} />
            </View>
          ))}
        </View>
      ))}
      {done.length > 0 && (
        <Card>
          <Pressable onPress={() => setDoneOpen(!doneOpen)} accessibilityRole="button" accessibilityState={{ expanded: doneOpen }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="checkmark-circle" size={20} color={colors.have} />
            <View style={{ flex: 1 }}><H2>Done ({done.length})</H2></View>
            <Ionicons name={doneOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Pressable>
          {doneOpen && done.map((d) => (
            <Row key={d.uri} style={{ backgroundColor: colors.haveSoft, borderRadius: 8, padding: 10, justifyContent: 'space-between' }}>
              <Text style={{ flex: 1, fontWeight: '600', color: colors.text }}>{d.label}</Text>
              <Button small variant="ghost" title="Mark not done" loading={saving.has(d.uri)}
                // eslint-disable-next-line react-hooks/refs -- request() reads refs only when pressed, not during render
                accessibilityLabel={`Mark ${d.label} not done`} onPress={() => request(d.uri, d.label, 'in_progress')} />
            </Row>
          ))}
        </Card>
      )}
    </View>
  );
}

function MilestoneCard({ skill, status, onSet, busy, onSuggest, open, onToggle, highlight }: {
  skill: RoadmapSkill; status: MilestoneStatus; onSet: (s: MilestoneStatus) => void; busy: boolean; onSuggest?: () => void;
  open: boolean; onToggle: () => void; highlight?: boolean;
}) {
  return (
    <Card style={[
      { borderLeftWidth: 4, borderLeftColor: status === 'completed' ? colors.have : status === 'in_progress' ? colors.progress : colors.missing },
      highlight && { backgroundColor: colors.primarySoft },
    ]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open, busy }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: colors.text }}>{skill.label}</Text>
        {busy && <ActivityIndicator size="small" color={colors.primary} accessibilityLabel="Saving" />}
        {skill.resources.length > 0 && <Badge tone="optional" label={`${skill.resources.length} resource${skill.resources.length === 1 ? '' : 's'}`} />}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      <View accessibilityState={{ busy }}>
        <Row style={{ flexWrap: 'wrap', opacity: busy ? 0.5 : 1 }}>
          {MS.map((m) => (
            <Chip key={m.value} label={m.label} tone={status === m.value ? m.tone : undefined}
              onPress={busy || status === m.value ? undefined : () => onSet(m.value)} />
          ))}
        </Row>
      </View>
      {open && (
        <View style={{ gap: 8 }}>
          {skill.resources.length === 0 && <P muted small>No learning resource linked to this skill yet. Know a good one? Suggest it below.</P>}
          {skill.resources.map((r) => {
            const host = linkHost(r.url);
            return (
            <Pressable key={r.url} onPress={() => openExternal(r.url)} accessibilityRole="link"
              accessibilityHint={host ? `Opens ${host} in your browser` : undefined}
              style={{ backgroundColor: colors.bg, padding: 10, borderRadius: 8, gap: 4 }}>
              <Text style={{ fontWeight: '600', color: colors.primary }}>{r.title}</Text>
              {host && <Text style={{ fontSize: 12, color: colors.muted }}>{host}</Text>}
              <Row style={{ flexWrap: 'wrap' }}>
                <P small muted>{r.provider}</P>
                {r.is_local && <Badge tone="gold" label="Sri Lankan" />}
                {r.cost_lkr != null && <Badge tone="optional" label={r.cost_lkr > 0 ? lkr(r.cost_lkr) : 'Free'} />}
              </Row>
            </Pressable>
            );
          })}
          {onSuggest && <Button small title="Suggest a resource" variant="secondary" icon="add-circle-outline" onPress={onSuggest} style={{ alignSelf: 'flex-start' }} />}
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

// O*NET evidence: keep in step with web pages/Careers.tsx OnetPanel.
function JobView({ uri }: { uri: string }) {
  const [allTasks, setAllTasks] = useState(false);
  const o = useQuery({ queryKey: ['onet', uri], queryFn: () => Api.onet(uri), staleTime: 60 * 60_000,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 });
  if (o.isLoading) return <Loading />;
  if (o.error instanceof ApiError && o.error.status === 404) {
    return <Empty icon="briefcase-outline" title="No job details for this career yet" body="Only the target careers have O*NET job details." />;
  }
  if (o.error) return <ErrorBox error={o.error} onRetry={() => o.refetch()} />;
  const d = o.data!;
  const tasks = allTasks ? d.tasks : d.tasks.slice(0, 4);
  return (
    <View style={{ gap: 12 }}>
      <Card>
        <H2>Typical tasks</H2>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge tone="progress" label={`O*NET: ${d.title}`} />
          {d.job_zone_name && <Badge tone="optional" label={d.job_zone_name.replace(/^Job Zone [^:]+: /, '')} />}
        </Row>
        {tasks.map((t) => <P key={t}>• {t}</P>)}
        {d.tasks.length > 4 && (
          <Button title={allTasks ? 'Show fewer' : `Show all ${d.tasks.length}`} variant="ghost" onPress={() => setAllTasks(!allTasks)} />
        )}
      </Card>
      {d.in_demand_technologies.length > 0 && (
        <Card>
          <H2>Technologies employers ask for</H2>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {d.in_demand_technologies.map((t) => <Chip key={t} label={t} />)}
          </View>
        </Card>
      )}
      {(d.top_skills.length > 0 || d.top_knowledge.length > 0 || d.sample_titles.length > 0) && (
        <Card>
          {d.top_skills.length > 0 && <P><Text style={{ fontWeight: '700' }}>Most important skills: </Text>{d.top_skills.map((r) => r.name).join(', ')}</P>}
          {d.top_knowledge.length > 0 && <P><Text style={{ fontWeight: '700' }}>Knowledge: </Text>{d.top_knowledge.map((r) => r.name).join(', ')}</P>}
          {d.sample_titles.length > 0 && <P><Text style={{ fontWeight: '700' }}>{"Job titles you'll see: "}</Text>{d.sample_titles.join(' · ')}</P>}
          {d.job_zone_education && <P muted small>{d.job_zone_education}</P>}
        </Card>
      )}
      <P muted small>{d.mapping_note} {d.attribution}</P>
    </View>
  );
}

// Salary wording and rules: keep in step with web pages/Careers.tsx SalaryBars.
const LEVEL: Record<string, string> = { entry: 'Entry level', mid: 'Mid level', senior: 'Senior' };
const LEVEL_ORDER: Record<string, number> = { entry: 0, mid: 1, senior: 2 };
const levelName = (level: string) => LEVEL[level] ?? level;
const periodName = (value: string) => value === 'month' ? 'Monthly' : value === 'year' ? 'Yearly' : value === 'mixed' ? 'Mixed period' : value;
const payName = (value: string) => value === 'net' ? 'take-home' : value;
/** Spoken after an amount: "a month", "a year", or a warning that the period isn't consistent. */
const periodSuffix = (value: string) => value === 'month' ? ' a month' : value === 'year' ? ' a year' : ' (mixed periods)';
const axisLabel = (value: number) => value === 0 ? '0' : value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : `${Math.round(value / 1000)}k`;

/** Official sector and occupation-group averages. Keep in step with web components/CareerDetails.tsx BenchmarkCard. */
function BenchmarkCard() {
  const { data } = useQuery({ queryKey: ['salary-benchmark'], queryFn: Api.salaryBenchmark, staleTime: 60 * 60_000 });
  if (!data) return null;
  const pages = [...new Set(data.figures.map((f) => `${f.source_table}, page ${f.source_page}`))].join('; ');
  return (
    <Card>
      <H2>{`Official averages, ${data.reference_year}`}</H2>
      <P small muted>Average monthly pay before deductions, in Sri Lanka</P>
      {data.figures.map((f) => (
        <Row key={f.benchmark_id} style={{ justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ flex: 1, fontSize: 14, color: colors.text }}>{f.label}</Text>
          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{lkr(f.mean_lkr)}</Text>
        </Row>
      ))}
      <P small muted>{data.note}</P>
      <Pressable accessibilityRole="link" onPress={() => openExternal(data.source_url)} hitSlop={8}>
        <Text style={{ color: colors.primary, fontSize: 12, textDecorationLine: 'underline' }}>{`Source: ${data.source_name} (${pages})`}</Text>
      </Pressable>
    </Card>
  );
}

function SalaryView({ uri }: { uri: string }) {
  const s = useQuery({ queryKey: ['salary', uri], queryFn: () => Api.salary(uri) });
  const scale = useQuery({ queryKey: ['salary-scale'], queryFn: Api.salaryScale, staleTime: 10 * 60_000 });
  const [sourcesOpen, setSourcesOpen] = useState(false);
  if (s.isLoading) return <Loading />;
  if (s.error) return <ErrorBox error={s.error} onRetry={() => s.refetch()} />;

  // Like the web: only levels with enough approved evidence, ordered entry → mid → senior.
  const rows = (s.data ?? [])
    .filter((row) => row.sufficient && (row.median_min_lkr != null || row.median_max_lkr != null))
    .sort((a, b) => (LEVEL_ORDER[a.experience_level] ?? 3) - (LEVEL_ORDER[b.experience_level] ?? 3) || a.experience_level.localeCompare(b.experience_level));
  if (!rows.length) return <Empty icon="cash-outline" title="Not enough verified salary evidence for this role yet" body="Salary figures appear when there is enough approved evidence to show a level." />;

  const vals = rows.flatMap((r) => [r.median_min_lkr, r.median_max_lkr]).filter((n): n is number => n != null);
  const step = (n: number) => n > 500_000 ? 100_000 : 50_000;
  const roundMax = (n: number) => Math.ceil(n / step(n)) * step(n);
  const sharedMax = scale.data?.max_lkr;
  const hi = roundMax(sharedMax && sharedMax > 0 ? sharedMax : Math.max(...vals));
  const pos = (n: number) => Math.max(0, Math.min(100, (n / hi) * 100));

  const includesDemo = rows.some((row) => row.includes_demo);
  const sourceCount = (row: SalarySummary) => row.includes_demo ? row.observations : row.real_observations;
  const observations = rows.reduce((sum, row) => sum + sourceCount(row), 0);
  const periods = new Set(rows.map((row) => row.period));
  const payTypes = new Set(rows.map((row) => row.gross_or_net));
  const period = periods.size === 1 ? periodName(rows[0].period) : 'Mixed period';
  const payType = payTypes.size === 1 ? payName(rows[0].gross_or_net) : 'mixed';
  const latest = rows.map((row) => row.latest_observation).filter((value): value is string => !!value).sort().at(-1);
  const latestDate = latest ? new Date(`${latest}T00:00:00`) : null;
  const latestLabel = latestDate ? new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }).format(latestDate) : null;
  const staleBoundary = new Date();
  staleBoundary.setMonth(staleBoundary.getMonth() - 18);
  const stale = !!latestDate && latestDate < staleBoundary;

  return (
    <View style={{ gap: 12 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
        <H2>{rows.some((row) => row.period !== 'month') ? 'Salary in Sri Lanka' : 'Monthly salary in Sri Lanka'}</H2>
        {includesDemo
          ? <Badge tone="demo" label="Demo figures, not real" />
          : <View accessibilityLabel="Verified by the CGU" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, backgroundColor: colors.haveSoft, paddingHorizontal: 9, paddingVertical: 5 }}>
              <Ionicons name="checkmark-circle" size={14} color={colors.have} /><Text style={{ color: colors.have, fontSize: 11, fontWeight: '700' }}>Verified by the CGU</Text>
            </View>}
      </Row>
      <Card>
        <P muted small>Typical range: the middle value of the lowest and highest salaries in each advert or survey. Real offers can be lower or higher.</P>
        {rows.map((r) => {
          const a = r.median_min_lkr, b = r.median_max_lkr;
          const count = sourceCount(r);
          const name = levelName(r.experience_level);
          const barValue = (a ?? b)!;
          const left = pos(a ?? barValue);
          const width = Math.max(pos(b ?? barValue) - left, 3);
          const rangeLabel = a == null ? `Up to ${lkr(b)}` : b == null ? `From ${lkr(a)}` : `Typical: ${lkr(a)} – ${lkr(b)}`;
          const spoken = `${name}, ${a == null ? `up to ${lkr(b)}` : b == null ? `from ${lkr(a)}` : `typical ${lkr(a)} to ${lkr(b)}`}${periodSuffix(r.period)}${r.gross_or_net === 'net' ? ', take-home' : ''}, median of ${count} source${count === 1 ? '' : 's'}.`;
          return (
            <View key={r.experience_level} accessible accessibilityRole="image" accessibilityLabel={spoken} style={{ gap: 4, paddingVertical: 4 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{name}</Text>
              <View style={{ height: 28, borderRadius: 14, backgroundColor: colors.bg, overflow: 'hidden' }}>
                {[0, 1, 2, 3, 4].map((i) => <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${i * 25}%`, borderLeftWidth: 1, borderLeftColor: colors.border }} />)}
                <View style={{ position: 'absolute', top: 6, bottom: 6, left: `${left}%`, width: `${width}%`, borderRadius: 8, backgroundColor: colors.primary }} />
              </View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{rangeLabel}</Text>
              <Text style={{ fontSize: 12, color: colors.muted }}>median of {count} source{count === 1 ? '' : 's'}</Text>
            </View>
          );
        })}
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {[0, 1, 2, 3, 4].map((i) => <Text key={i} style={{ fontSize: 10, color: colors.muted }}>{axisLabel((hi * i) / 4)}</Text>)}
        </View>
        <P small muted>
          {period}, {payType}. Median of {observations} source{observations === 1 ? '' : 's'} {includesDemo ? 'including demo figures' : 'reviewed by the Career Guidance Unit'}.
          {latestLabel ? ` Latest from ${latestLabel}${stale ? ' · may be out of date' : ''}.` : ''}
        </P>
      </Card>
      {rows.some((row) => row.sources.length > 0) && <View style={{ gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: sourcesOpen }} onPress={() => setSourcesOpen((open) => !open)} hitSlop={8}>
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' }}>Sources</Text>
        </Pressable>
        {sourcesOpen && rows.map((row) => (
          <P key={row.experience_level} small muted>
            <Text style={{ fontWeight: '700', color: colors.text }}>{levelName(row.experience_level)}: </Text>
            {row.sources.length ? row.sources.join(', ') : 'No source names recorded'}
          </P>
        ))}
      </View>}
    </View>
  );
}
