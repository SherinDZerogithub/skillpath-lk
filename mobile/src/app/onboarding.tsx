import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import { ANSWERS, interestFit, QUESTIONS, RIASEC_NAMES, RiasecType, scoreRiasec } from '@/lib/riasec';
import { Badge, Button, Card, Chip, ErrorBox, Field, H2, P, Progress, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

type Step = 'about' | 'quiz' | 'result' | 'target' | 'area';
const ORDER: Step[] = ['about', 'quiz', 'result', 'target', 'area'];

export default function Onboarding() {
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });

  const [step, setStep] = useState<Step>('about');
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [postal, setPostal] = useState('');
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    const p = profile.data;
    if (!p) return;
    setName((n) => n || p.full_name || '');
    setTarget((t) => t ?? p.target_occupation_uri);
    setPostal((x) => x || p.postal_code || '');
    setConsent(p.research_consent);
  }, [profile.data]);

  const answered = Object.keys(answers).length;
  const { code, scores } = scoreRiasec(answers);
  const max = Math.max(1, ...Object.values(scores));

  const save = useMutation({
    mutationFn: () =>
      Api.updateProfile({
        full_name: name.trim() || null,
        riasec_code: answered === QUESTIONS.length ? code : profile.data?.riasec_code ?? null,
        target_occupation_uri: target,
        postal_code: postal.trim() || null,
        research_consent: consent,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      router.back();
    },
  });

  const next = () => setStep(ORDER[ORDER.indexOf(step) + 1]);
  const back = () => setStep(ORDER[Math.max(0, ORDER.indexOf(step) - 1)]);
  const sortedCareers = [...(careers.data ?? [])].sort((a, b) => (interestFit(code, b.display_name) ?? 0) - (interestFit(code, a.display_name) ?? 0));

  return (
    <Screen>
      <Progress value={(ORDER.indexOf(step) + 1) / ORDER.length} color={colors.gold} />

      {step === 'about' && (
        <Card>
          <H2>Welcome to SkillPath LK</H2>
          <P muted>Four quick steps: your name, a 2-minute interest check, a target career and your area. You can change everything later.</P>
          <Field label="Your name" value={name} onChangeText={setName} placeholder="e.g. Nimal Perera" />
          <Button title="Continue" onPress={next} />
          <Button title="Skip for now" variant="ghost" onPress={() => router.back()} />
        </Card>
      )}

      {step === 'quiz' && (
        <>
          <Card>
            <H2>What would you enjoy?</H2>
            <P muted small>{answered} of {QUESTIONS.length} answered. There are no right answers.</P>
          </Card>
          {QUESTIONS.map((q, i) => (
            <Card key={i} style={{ paddingVertical: 12 }}>
              <P>{q.text}</P>
              <Row>
                {ANSWERS.map((a) => (
                  <Chip key={a.value} label={a.label} selected={answers[i] === a.value} onPress={() => setAnswers((x) => ({ ...x, [i]: a.value }))} />
                ))}
              </Row>
            </Card>
          ))}
          <Button title="See my interest code" onPress={next} disabled={answered < QUESTIONS.length} />
          <Button title="Back" variant="ghost" onPress={back} />
        </>
      )}

      {step === 'result' && (
        <Card>
          <H2>Your interest code: {code}</H2>
          <P muted small>Holland (RIASEC) types, strongest first. It guides suggestions only; it never limits what you can choose.</P>
          {(Object.keys(scores) as RiasecType[]).sort((a, b) => scores[b] - scores[a]).map((t) => (
            <View key={t} style={{ gap: 4 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ flex: 1, color: colors.text, fontWeight: code.includes(t) ? '700' : '400' }}>{RIASEC_NAMES[t]}</Text>
                <Text style={{ color: colors.muted }}>{scores[t]}/6</Text>
              </Row>
              <Progress value={scores[t] / max} color={code.includes(t) ? colors.primary : colors.optional} />
            </View>
          ))}
          <Button title="Choose a target career" onPress={next} />
          <Button title="Back" variant="ghost" onPress={back} />
        </Card>
      )}

      {step === 'target' && (
        <>
          <Card>
            <H2>Pick a target career</H2>
            <P muted small>Sorted by how well each fits your interests ({code}). Your roadmap is built for this career.</P>
          </Card>
          {careers.error && <ErrorBox error={careers.error} />}
          {sortedCareers.map((c) => {
            const fit = interestFit(code, c.display_name);
            const sel = target === c.uri;
            return (
              <Pressable key={c.uri} onPress={() => setTarget(c.uri)}>
                <Card style={sel ? { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primarySoft } : undefined}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{c.display_name}</Text>
                    {fit !== null && fit >= 0.5 && <Badge tone="gold" label="Interest match" />}
                  </Row>
                  <P small muted>ESCO: {c.label}</P>
                </Card>
              </Pressable>
            );
          })}
          <Button title="Continue" onPress={next} disabled={!target} />
          <Button title="Back" variant="ghost" onPress={back} />
        </>
      )}

      {step === 'area' && (
        <Card>
          <H2>Your area (optional)</H2>
          <Field
            label="Postal code"
            value={postal}
            onChangeText={(t) => setPostal(t.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={5}
            placeholder="e.g. 10250"
            hint="Only the postal area is used, to show how far in-person peer sessions are."
          />
          <Row style={{ justifyContent: 'space-between' }}>
            <P style={{ flex: 1 }}>I agree that my anonymised data may be used in the SkillPath LK research study</P>
            <Switch value={consent} onValueChange={setConsent} trackColor={{ true: colors.primary }} />
          </Row>
          {save.error && <ErrorBox error={save.error} />}
          <Button title="Finish" icon="checkmark" onPress={() => save.mutate()} loading={save.isPending} />
          <Button title="Back" variant="ghost" onPress={back} />
        </Card>
      )}
    </Screen>
  );
}
