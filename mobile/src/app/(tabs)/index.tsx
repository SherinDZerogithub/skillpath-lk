import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { pct } from '@/lib/format';
import { interestFit } from '@/lib/riasec';
import { Badge, Button, Card, Chip, ErrorBox, H1, H2, Loading, P, Progress, Row, Screen } from '@/ui/components';
import { DemoBanner } from '@/ui/DemoBanner';
import { colors } from '@/ui/theme';

export default function Home() {
  const { user } = useAuth();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const target = profile.data?.target_occupation_uri ?? null;
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const compare = useQuery({ queryKey: ['compare'], queryFn: Api.compare, enabled: user?.role === 'student' });
  const roadmap = useQuery({ queryKey: ['roadmap', target, false], queryFn: () => Api.roadmap(target!), enabled: !!target });

  const refresh = () => {
    profile.refetch();
    compare.refetch();
    roadmap.refetch();
  };
  const name = (profile.data?.full_name || user?.email.split('@')[0] || '').split(' ')[0];
  const targetName = careers.data?.find((c) => c.uri === target)?.display_name;
  const nextSkills = roadmap.data?.steps[0]?.slice(0, 4) ?? [];
  const confirmed = profile.data?.skills.filter((s) => s.confirmed) ?? [];
  const uniqueSkills = new Set(confirmed.map((s) => s.skill_uri)).size;

  return (
    <Screen refreshing={profile.isRefetching} onRefresh={refresh}>
      <H1>Hello{name ? `, ${name}` : ''} 👋</H1>
      <DemoBanner />
      {profile.error && <ErrorBox error={profile.error} onRetry={refresh} />}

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
            <H2>Your target career</H2>
            {profile.data?.riasec_code && <Badge tone="gold" label={`Interests ${profile.data.riasec_code}`} />}
          </Row>
          {target && roadmap.data ? (
            <>
              <P>{targetName ?? 'Selected career'}</P>
              <Progress value={roadmap.data.essential_coverage} />
              <P muted small>{pct(roadmap.data.essential_coverage)} of essential skills covered · {uniqueSkills} confirmed skills</P>
              {nextSkills.length > 0 && (
                <>
                  <P small style={{ fontWeight: '700', marginTop: 6 }}>Learn next</P>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {nextSkills.map((s) => <Chip key={s.uri} label={s.label} tone="missing" />)}
                  </View>
                </>
              )}
              <Button title="Open roadmap" icon="map-outline" onPress={() => router.push({ pathname: '/career', params: { uri: target } })} />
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
          <P muted small>Skills only count once you confirm them.</P>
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
  );
}
