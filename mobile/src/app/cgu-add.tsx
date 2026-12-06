import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Skill } from '@/api/types';
import { Button, Card, Chip, ErrorBox, Field, H2, P, Row, Screen, Segmented } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';
import { colors } from '@/ui/theme';

type Kind = 'salary' | 'resource' | 'prerequisite';
const today = () => new Date().toISOString().slice(0, 10);
const num = (t: string) => (t.trim() ? Number(t) : null);

/** CGU adds new evidence. It enters the review queue as "pending" like every other record. */
export default function CguAdd() {
  const [kind, setKind] = useState<Kind>('salary');
  return (
    <Screen>
      <Segmented<Kind>
        value={kind}
        onChange={setKind}
        options={[{ value: 'salary', label: 'Salary' }, { value: 'resource', label: 'Resource' }, { value: 'prerequisite', label: 'Prereq' }]}
      />
      {kind === 'salary' && <SalaryForm />}
      {kind === 'resource' && <ResourceForm />}
      {kind === 'prerequisite' && <PrereqForm />}
    </Screen>
  );
}

function useSubmit<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cgu-queue'] });
      router.back();
    },
  });
}

function PickedSkill({ label, skill, onPick, onClear }: { label: string; skill: Skill | null; onPick: (s: Skill) => void; onClear: () => void }) {
  return skill ? (
    <>
      <P small style={{ fontWeight: '700' }}>{label}</P>
      <Chip label={`${skill.label}  ✕`} selected onPress={onClear} />
    </>
  ) : <SkillPicker label={label} onPick={onPick} />;
}

function SalaryForm() {
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const [occ, setOcc] = useState<string | null>(null);
  const [f, setF] = useState({ job_title: '', level: 'entry', min: '', max: '', date: today(), location: 'Colombo', source_name: '', source_url: '', method: 'job_ad', gross: 'gross' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = useSubmit(() =>
    Api.addSalary({
      occupation_uri: occ!, job_title: f.job_title.trim(), experience_level: f.level, min_lkr: num(f.min), max_lkr: num(f.max),
      period: 'month', gross_or_net: f.gross, observation_date: f.date, location: f.location.trim() || null,
      source_name: f.source_name.trim(), source_url: f.source_url.trim(), method: f.method,
    }),
  );
  return (
    <Card>
      <H2>Salary observation (monthly LKR)</H2>
      <P small style={{ fontWeight: '700' }}>Career</P>
      <Row style={{ flexWrap: 'wrap' }}>
        {careers.data?.map((c) => <Chip key={c.uri} label={c.display_name} selected={occ === c.uri} onPress={() => setOcc(c.uri)} />)}
      </Row>
      <Field label="Job title as advertised" value={f.job_title} onChangeText={set('job_title')} />
      <Row style={{ flexWrap: 'wrap' }}>
        {['entry', 'mid', 'senior'].map((l) => <Chip key={l} label={l} selected={f.level === l} onPress={() => set('level')(l)} />)}
        {['gross', 'net'].map((g) => <Chip key={g} label={g} selected={f.gross === g} onPress={() => set('gross')(g)} />)}
      </Row>
      <Row>
        <Field label="Min LKR" keyboardType="numeric" value={f.min} onChangeText={set('min')} style={{ minWidth: 140 }} />
        <Field label="Max LKR" keyboardType="numeric" value={f.max} onChangeText={set('max')} style={{ minWidth: 140 }} />
      </Row>
      <Field label="Observation date" value={f.date} onChangeText={set('date')} hint="YYYY-MM-DD" />
      <Field label="Location" value={f.location} onChangeText={set('location')} />
      <Field label="Source name" value={f.source_name} onChangeText={set('source_name')} placeholder="e.g. topjobs.lk" />
      <Field label="Source URL" value={f.source_url} onChangeText={set('source_url')} autoCapitalize="none" keyboardType="url" />
      <Row style={{ flexWrap: 'wrap' }}>
        {['job_ad', 'official_statistic', 'survey', 'other'].map((m) => <Chip key={m} label={m.replace('_', ' ')} selected={f.method === m} onPress={() => set('method')(m)} />)}
      </Row>
      {submit.error && <ErrorBox error={submit.error} />}
      <Button title="Add to review queue" onPress={() => submit.mutate(undefined)} loading={submit.isPending}
        disabled={!occ || !f.job_title.trim() || !f.source_name.trim() || !/^https?:\/\//.test(f.source_url) || !/^\d{4}-\d{2}-\d{2}$/.test(f.date)} />
    </Card>
  );
}

function ResourceForm() {
  const [skill, setSkill] = useState<Skill | null>(null);
  const [f, setF] = useState({ title: '', provider: '', url: '', cost: '' });
  const [local, setLocal] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = useSubmit(() =>
    Api.addResource({ title: f.title.trim(), provider: f.provider.trim(), url: f.url.trim(), skill_uri: skill!.uri, is_local: local, cost_lkr: num(f.cost), page_checked: today() }),
  );
  return (
    <Card>
      <H2>Learning resource</H2>
      <PickedSkill label="Skill it teaches" skill={skill} onPick={setSkill} onClear={() => setSkill(null)} />
      <Field label="Title" value={f.title} onChangeText={set('title')} />
      <Field label="Provider" value={f.provider} onChangeText={set('provider')} />
      <Field label="URL" value={f.url} onChangeText={set('url')} autoCapitalize="none" keyboardType="url" />
      <Field label="Cost (LKR, empty = free)" keyboardType="numeric" value={f.cost} onChangeText={set('cost')} />
      <Row style={{ justifyContent: 'space-between' }}>
        <P>Sri Lankan provider</P>
        <Switch value={local} onValueChange={setLocal} trackColor={{ true: colors.primary }} />
      </Row>
      {submit.error && <ErrorBox error={submit.error} />}
      <Button title="Add to review queue" onPress={() => submit.mutate(undefined)} loading={submit.isPending}
        disabled={!skill || !f.title.trim() || !f.provider.trim() || !/^https?:\/\//.test(f.url)} />
    </Card>
  );
}

function PrereqForm() {
  const [first, setFirst] = useState<Skill | null>(null);
  const [then, setThen] = useState<Skill | null>(null);
  const [f, setF] = useState({ evidence_url: '', evidence_location: '', rationale: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = useSubmit(() =>
    Api.proposePrerequisite({ prerequisite_skill_uri: first!.uri, dependent_skill_uri: then!.uri, scope: 'global', ...f }),
  );
  return (
    <Card>
      <H2>Learn-before link</H2>
      <P muted small>Approved links order every student's roadmap. A link that would create a cycle is refused on approval.</P>
      <PickedSkill label="Learn this first" skill={first} onPick={setFirst} onClear={() => setFirst(null)} />
      <PickedSkill label="…before this" skill={then} onPick={setThen} onClear={() => setThen(null)} />
      <Field label="Evidence URL" value={f.evidence_url} onChangeText={set('evidence_url')} autoCapitalize="none" keyboardType="url" placeholder="Curriculum or syllabus page" />
      <Field label="Where in the evidence" value={f.evidence_location} onChangeText={set('evidence_location')} placeholder="e.g. Module CS2101, prerequisites section" />
      <Field label="Rationale" multiline value={f.rationale} onChangeText={set('rationale')} />
      {submit.error && <ErrorBox error={submit.error} />}
      <Button title="Add to review queue" onPress={() => submit.mutate(undefined)} loading={submit.isPending}
        disabled={!first || !then || first.uri === then.uri || !/^https?:\/\//.test(f.evidence_url) || !f.rationale.trim()} />
    </Card>
  );
}
