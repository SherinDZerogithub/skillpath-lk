import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, BackHandler, Pressable, Text, View } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { useConfig } from '@/lib/config';
import { setOnboardingDismissed } from '@/lib/onboarding';
import { ANSWERS, interestFit, QUESTIONS, RIASEC_NAMES, RiasecType, scoreRiasec } from '@/lib/riasec';
import { Badge, Button, Card, Chip, ErrorBox, Field, H2, P, Progress, Row, Screen } from '@/ui/components';
import { consentPatch, hasCurrentConsent, ResearchConsent } from '@/ui/ResearchConsent';
import { colors } from '@/ui/theme';

type Step = 'about' | 'quiz' | 'result' | 'target' | 'area';
const ORDER: Step[] = ['about', 'quiz', 'result', 'target', 'area'];
const STEP_TITLES: Record<Step, string> = {
  about: 'About you',
  quiz: 'Interests',
  result: 'Your code',
  target: 'Target career',
  area: 'Your area',
};
// Back actions coming from the header arrow, the iOS swipe and the Android back button.
// Anything else (e.g. the sign-out guard resetting the stack) is never blocked.
const BACK_ACTIONS = new Set(['GO_BACK', 'POP', 'POP_TO_TOP']);

type BeforeRemoveEvent = { preventDefault: () => void; data: { action: { type: string } } };
type OnboardingNavigation = {
  addListener: (event: 'beforeRemove', listener: (e: BeforeRemoveEvent) => void) => () => void;
  dispatch: (action: BeforeRemoveEvent['data']['action']) => void;
  setOptions: (options: { gestureEnabled?: boolean }) => void;
};

export default function Onboarding() {
  const { user } = useAuth();
  const navigation = useNavigation() as unknown as OnboardingNavigation;
  const saved = useRef(false);
  /** Set once leaving was chosen on purpose (Skip, or "Leave" in the prompt), so it isn't asked again. */
  const leaving = useRef(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  /** Position and height of each question card inside the scroll content, from onLayout. */
  const questionLayout = useRef<Record<number, { y: number; height: number }>>({});
  const scrollY = useRef(0);
  const viewportH = useRef(0);
  /** True while the student is dragging, the list is coasting, or they stopped < 0.5 s ago: auto-scroll then stays out of the way. */
  const userScrolling = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const config = useConfig();

  const [step, setStep] = useState<Step>('about');
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [pickedCareer, setPickedCareer] = useState(false);
  const [postal, setPostal] = useState('');
  const [consent, setConsent] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);

  useEffect(() => {
    const p = profile.data;
    if (!p) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fills empty fields from the saved profile; never overwrites typing
    setName((n) => n || p.full_name || '');
    setTarget((t) => t ?? p.target_occupation_uri);
    setPostal((x) => x || p.postal_code || '');
  }, [profile.data]);
  useEffect(() => {
    // Consent only counts for the current information sheet version.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- consent follows the server until the student touches it
    if (!consentTouched) setConsent(hasCurrentConsent(profile.data, config.data));
  }, [profile.data, config.data, consentTouched]);

  const answered = Object.keys(answers).length;
  const { code, scores } = scoreRiasec(answers);
  const max = Math.max(1, ...Object.values(scores));
  const stepIndex = ORDER.indexOf(step);
  const firstUnanswered = QUESTIONS.findIndex((_, i) => answers[i] === undefined);
  const nameChanged = name.trim() !== (profile.data?.full_name ?? '').trim();
  const dirty = answered > 0 || pickedCareer || nameChanged;

  const save = useMutation({
    mutationFn: () =>
      Api.updateProfile({
        full_name: name.trim() || null,
        riasec_code: answered === QUESTIONS.length ? code : profile.data?.riasec_code ?? null,
        target_occupation_uri: target,
        postal_code: postal.trim() || null,
        ...consentPatch(consent, profile.data, config.data),
      }),
    onSuccess: async () => {
      saved.current = true;
      await qc.invalidateQueries();
      router.back();
    },
  });

  const next = () => setStep(ORDER[Math.min(ORDER.length - 1, stepIndex + 1)]);
  const back = useCallback(() => setStep((s) => ORDER[Math.max(0, ORDER.indexOf(s) - 1)]), []);

  // Every step starts at the top, and screen readers hear which step they're on.
  const firstRender = useRef(true);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (firstRender.current) { firstRender.current = false; return; }
    AccessibilityInfo.announceForAccessibility(`Step ${stepIndex + 1} of ${ORDER.length}, ${STEP_TITLES[step]}`);
  }, [step, stepIndex]);

  // Android back button: go to the previous step instead of closing setup.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step === 'about') return false; // falls through to beforeRemove below
        back();
        return true;
      });
      return () => sub.remove();
    }, [step, back]),
  );

  // The native iOS swipe can't be cancelled once it starts, so only allow it when leaving is harmless.
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: step === 'about' && !dirty });
  }, [navigation, step, dirty]);

  // Header arrow / gestures / any other back: previous step, or confirm before discarding answers.
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (saved.current) return;
      const dismiss = () => { if (user?.id) void setOnboardingDismissed(user.id); };
      if (leaving.current || !BACK_ACTIONS.has(e.data.action.type)) { dismiss(); return; }
      if (step !== 'about') {
        e.preventDefault();
        back();
        return;
      }
      if (!dirty) { dismiss(); return; }
      e.preventDefault();
      Alert.alert('Leave setup?', "Your answers so far won't be saved.", [
        { text: 'Keep going', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => { leaving.current = true; navigation.dispatch(e.data.action); },
        },
      ]);
    });
  }, [navigation, user?.id, step, dirty, back]);

  const skip = async () => {
    leaving.current = true;
    if (user?.id) await setOnboardingDismissed(user.id);
    router.back();
  };

  useEffect(() => () => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);

  const flash = (i: number) => {
    setHighlighted(i);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlighted(null), 1500);
  };

  const scrollToQuestion = (i: number, offsetRatio = 0) => {
    const l = questionLayout.current[i];
    if (!l) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, l.y - 16 - viewportH.current * offsetRatio), animated: true });
  };

  const jumpToUnanswered = () => {
    if (firstUnanswered < 0) return;
    scrollToQuestion(firstUnanswered);
    flash(firstUnanswered);
    AccessibilityInfo.announceForAccessibility(`Question ${firstUnanswered + 1}: ${QUESTIONS[firstUnanswered].text}`);
  };

  const answer = (i: number, value: number) => {
    const firstTime = answers[i] === undefined;
    const nextAnswers = { ...answers, [i]: value };
    setAnswers(nextAnswers);
    // Gently bring the next unanswered question into view, but only when it is off-screen and the
    // student isn't scrolling themselves (or has only just stopped).
    if (!firstTime || userScrolling.current) return;
    const j = QUESTIONS.findIndex((_, k) => k > i && nextAnswers[k] === undefined);
    const l = questionLayout.current[j];
    if (j < 0 || !l) return;
    const visible = l.y >= scrollY.current && l.y + l.height <= scrollY.current + viewportH.current;
    if (!visible) scrollToQuestion(j, 0.25);
  };

  const startUserScroll = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    userScrolling.current = true;
  };
  const settleUserScroll = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => { userScrolling.current = false; }, 500);
  };

  const scrollProps = {
    scrollEventThrottle: 64,
    onLayout: (e: { nativeEvent: { layout: { height: number } } }) => { viewportH.current = e.nativeEvent.layout.height; },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.current = e.nativeEvent.contentOffset.y; },
    onScrollBeginDrag: startUserScroll,
    onMomentumScrollBegin: startUserScroll,
    // A drag without momentum never fires onMomentumScrollEnd, so a drag end also settles;
    // if momentum follows, onMomentumScrollBegin cancels that.
    onScrollEndDrag: settleUserScroll,
    onMomentumScrollEnd: settleUserScroll,
  };

  const sortedCareers = [...(careers.data ?? [])].sort((a, b) => (interestFit(code, b.display_name) ?? 0) - (interestFit(code, a.display_name) ?? 0));

  return (
    <Screen
      scrollRef={scrollRef}
      scrollProps={scrollProps}
      header={
        <View style={{ paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.bg }}>
          <Progress value={(stepIndex + 1) / ORDER.length} color={colors.gold} />
        </View>
      }
      footer={step === 'quiz' ? (
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: colors.text, fontWeight: '600' }} accessibilityLiveRegion="polite">
              {answered} of {QUESTIONS.length} answered
            </Text>
          </Row>
          <Progress value={answered / QUESTIONS.length} color={colors.primary} />
          {firstUnanswered >= 0
            ? <Button title="Next unanswered" icon="arrow-down" variant="ghost" onPress={jumpToUnanswered} />
            : <Button title="See my interest code" onPress={next} />}
        </>
      ) : undefined}
    >
      <Stack.Screen options={{ title: `Step ${stepIndex + 1} of ${ORDER.length} · ${STEP_TITLES[step]}` }} />

      {step === 'about' && (
        <Card>
          <H2>Welcome to SkillPath LK</H2>
          <P muted>Five quick steps: your name, a 2-minute interest check, your interest code, a target career and your area. You can change everything later.</P>
          <Field label="Your name" value={name} onChangeText={setName} placeholder="e.g. Nimal Perera" />
          <Button title="Continue" onPress={next} />
          <Button title="Skip for now" variant="ghost" onPress={skip} />
        </Card>
      )}

      {step === 'quiz' && (
        <>
          <Card>
            <H2>What would you enjoy?</H2>
            <P muted small>{QUESTIONS.length} short questions. There are no right answers.</P>
          </Card>
          {QUESTIONS.map((q, i) => (
            <View key={i} onLayout={(e) => { questionLayout.current[i] = { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height }; }}>
              <Card style={[{ paddingVertical: 12 }, highlighted === i && { borderColor: colors.gold, borderWidth: 2, backgroundColor: colors.goldSoft }]}>
                <P>{i + 1}. {q.text}</P>
                <Row>
                  {ANSWERS.map((a) => (
                    <Chip key={a.value} label={a.label} selected={answers[i] === a.value} onPress={() => answer(i, a.value)} />
                  ))}
                </Row>
              </Card>
            </View>
          ))}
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
              <Pressable
                key={c.uri}
                onPress={() => { setTarget(c.uri); setPickedCareer(true); }}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
              >
                <Card style={sel ? { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primarySoft } : undefined}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.text }}>{c.display_name}</Text>
                    {fit !== null && fit >= 0.5 && <Badge tone="gold" label="Interest match" />}
                  </Row>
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
          <ResearchConsent
            profile={profile.data}
            config={config.data}
            value={consent}
            onChange={(value) => { setConsentTouched(true); setConsent(value); }}
            label="I agree that my anonymised data may be used in the SkillPath LK research study"
          />
          {save.error && <ErrorBox error={save.error} />}
          <Button title="Finish" icon="checkmark" onPress={() => save.mutate()} loading={save.isPending} />
          <Button title="Back" variant="ghost" onPress={back} />
        </Card>
      )}
    </Screen>
  );
}
