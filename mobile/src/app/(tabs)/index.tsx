import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { pct } from '@/lib/format';
import { interestFit } from '@/lib/riasec';
import { Badge, Button, Card, Chip, ErrorBox, H1, H2, Loading, P, Progress, Row, Screen, Snackbar } from '@/ui/components';
import { DemoBanner } from '@/ui/DemoBanner';
import { LevelCard, useLevel, useLevelUpCelebration } from '@/ui/LevelCard';
import { colors } from '@/ui/theme';

export default function Home() {
  const { user } = useAuth();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const target = profile.data?.target_occupation_uri ?? null;
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const compare = useQuery({ queryKey: ['compare'], queryFn: Api.compare, enabled: user?.role === 'student' });
  const roadmap = useQuery({ queryKey: ['roadmap', target, false], queryFn: () => Api.roadmap(target!), enabled: !!target });
  // Same key as career.tsx, so marking a skill Learning/Done there updates Home.
  const milestones = useQuery({
    queryKey: ['milestones', target], queryFn: () => Api.getMilestones(target!), enabled: !!target && user?.role === 'student',
  });
  const level = useLevel();
  const [levelUp, setLevelUp] = useState<string | null>(null);
  useLevelUpCelebration(level, setLevelUp);

  const refresh = () => {
    profile.refetch();
    careers.refetch();
    compare.refetch();
    roadmap.refetch();
    if (target && user?.role === 'student') milestones.refetch();
    level.refetch();
  };
  const name = (profile.data?.full_name || user?.email.split('@')[0] || '').split(' ')[0];
  const targetName = careers.data?.find((c) => c.uri === target)?.display_name;
  const confirmed = profile.data?.skills.filter((s) => s.confirmed) ?? [];
  const uniqueSkills = new Set(confirmed.map((s) => s.skill_uri)).size;

  // "Learn next": skills already marked Learning first, then the rest of the earliest stage, in API order.
  const ms = milestones.data ?? {};
  const stages = (roadmap.data?.steps ?? []).map((st) => st.filter((s) => ms[s.uri] !== 'completed')).filter((st) => st.length > 0);
  const remaining = stages.flat();
  const learning = remaining.filter((s) => ms[s.uri] === 'in_progress');
  const nextSkills = [...learning, ...(stages[0] ?? []).filter((s) => ms[s.uri] !== 'in_progress')].slice(0, 3);
  const moreCount = remaining.length - nextSkills.length;
  const targetCompare = compare.data?.find((c) => c.occupation_uri === target);
  const missing = targetCompare?.missing_essential ?? remaining.length;
  const openRoadmap = (params: Record<string, string> = {}) => router.push({ pathname: '/career', params: { uri: target!, ...params } });

  return (
    <View style={{ flex: 1 }}>
    <Screen refreshing={profile.isRefetching} onRefresh={refresh}>
      <H1>Hello{name ? `, ${name}` : ''} 👋</H1>
      <DemoBanner />
      {profile.error && <ErrorBox error={profile.error} onRetry={refresh} />}
      {level.student && level.ready && <LevelCard lv={level} />}

      {user?.role === 'student' && profile.data && !profile.data.riasec_code && !profile.data.target_occupation_uri && (
        <Card>
          <H2>Finish setting up</H2>
          <P muted>Take the 2-minute interest check and pick a target career.</P>
          <Button title="Continue setup" onPress={() => router.push('/onboarding')} />
        </Card>
      )}

      {user?.role === 'cgu' && (
        <Card onPress={() => router.navigate('/review')}>
          <H2>Career Guidance Unit</H2>
          <P muted>Review prerequisite edges, salary evidence, learning resources and marketplace reports.</P>
        </Card>
      )}
      {user?.role === 'it_admin' && (
        <Card onPress={() => router.navigate('/admin')}>
          <H2>IT Administration</H2>
          <P muted>Manage accounts, roles and departments.</P>
        </Card>
      )}

      {profile.isLoading ? <Loading /> : (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row style={{ gap: 6, alignItems: 'center' }}>
              <Ionicons name="star" size={18} color={colors.gold} />
              <H2>Your goal</H2>
            </Row>
            {profile.data?.riasec_code && <Badge tone="optional" label={`Interests ${profile.data.riasec_code}`} />}
          </Row>
          {target && roadmap.data ? (
            <>
              <P>{targetName ?? 'Selected career'}</P>
              <Progress value={roadmap.data.essential_coverage} />
              <P muted small>
                {pct(roadmap.data.essential_coverage)} of essential skills for {targetName ?? 'this career'}
                {missing > 0 ? ` · ${missing} to go` : ''}
              </P>
              {nextSkills.length > 0 ? (
                <>
                  <P small style={{ fontWeight: '700', marginTop: 6 }}>
                    {roadmap.data.ordered_by_prerequisites ? 'Learn next' : 'Skills to work on'}
                  </P>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {nextSkills.map((s) => {
                      const isLearning = ms[s.uri] === 'in_progress';
                      return (
                        <Chip key={s.uri}
                          label={isLearning ? `${s.label} · Learning` : s.label}
                          tone={isLearning ? 'progress' : undefined}
                          icon="arrow-forward" iconAfter
                          accessibilityLabel={`${s.label}${isLearning ? ', learning' : ''}, open in roadmap`}
                          onPress={() => openRoadmap({ skill: s.uri })} />
                      );
                    })}
                    {moreCount > 0 && (
                      <Chip label={`+${moreCount} more`} accessibilityLabel={`${moreCount} more skills, open roadmap`} onPress={() => openRoadmap()} />
                    )}
                  </View>
                </>
              ) : remaining.length === 0 && (
                <>
                  <P small style={{ fontWeight: '700', marginTop: 6 }}>{"You've covered every essential skill 🎉"}</P>
                  <Button small variant="ghost" title="See optional skills" icon="sparkles-outline" style={{ alignSelf: 'flex-start' }}
                    onPress={() => openRoadmap({ optional: '1' })} />
                </>
              )}
              <Button title="Open roadmap" icon="map-outline" onPress={() => openRoadmap()} />
            </>
          ) : target && roadmap.isLoading ? <Loading /> : (
            <>
              <P muted>Pick a career to get your skill gap and a step-by-step roadmap.</P>
              <Button title="Choose a career" icon="compass-outline" onPress={() => router.navigate('/careers')} />
            </>
          )}
          {roadmap.error && <ErrorBox error={roadmap.error} />}
        </Card>
      )}

      {user?.role === 'student' && (
        <Card>
          <H2>Add evidence of your skills</H2>
          <P muted small>
            Skills only count once you confirm them.
            {uniqueSkills > 0 ? ` ${uniqueSkills} skill${uniqueSkills === 1 ? '' : 's'} on your profile.` : ''}
          </P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button small title="GitHub" icon="logo-github" variant="secondary" onPress={() => router.push('/import/github')} />
            <Button small title="LinkedIn" icon="logo-linkedin" variant="secondary" onPress={() => router.push('/import/linkedin')} />
            <Button small title="Certificate" icon="document-text-outline" variant="secondary" onPress={() => router.push('/import/certificate')} />
            <Button small title="Add manually" icon="add" variant="ghost" onPress={() => router.push('/add-skill')} />
          </View>
        </Card>
      )}

      {compare.data && compare.data.length > 0 && (
        <Card>
          <H2>How close are you to each career?</H2>
          {compare.data.map((c) => {
            const fit = interestFit(profile.data?.riasec_code, c.display_name);
            return (
              <View key={c.occupation_uri} style={{ gap: 4, paddingVertical: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <P
                    style={{ fontWeight: c.occupation_uri === target ? '800' : '400', color: c.occupation_uri === target ? colors.primary : colors.text, flex: 1 }}
                  >
                    {c.display_name}
                  </P>
                  {fit !== null && fit >= 0.5 && <Badge tone="gold" label="Interest match" />}
                  <P small muted>{pct(c.essential_coverage)}</P>
                </Row>
                <Progress value={c.essential_coverage} color={c.occupation_uri === target ? colors.primary : colors.have} />
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
    {levelUp && <Snackbar key={levelUp} message={levelUp} onDismiss={() => setLevelUp(null)} />}
    </View>
  );
}
