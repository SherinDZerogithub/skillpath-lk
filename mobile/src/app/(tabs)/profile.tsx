import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Switch, Text } from 'react-native';

import { getServer } from '@/api/client';
import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, Divider, ErrorBox, Field, H2, Loading, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

const ROLE_LABEL = { student: 'Student', cgu: 'Career Guidance Unit', it_admin: 'IT Admin' } as const;

export default function ProfileTab() {
  const { user, signOut, refreshMe } = useAuth();
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const stats = useQuery({ queryKey: ['graph-stats'], queryFn: Api.graphStats, staleTime: 10 * 60_000 });

  const [name, setName] = useState('');
  const [github, setGithub] = useState('');
  const [postal, setPostal] = useState('');
  const [consent, setConsent] = useState(false);
  useEffect(() => {
    if (!profile.data) return;
    setName(profile.data.full_name ?? '');
    setGithub(profile.data.github_username ?? '');
    setPostal(profile.data.postal_code ?? '');
    setConsent(profile.data.research_consent);
  }, [profile.data]);

  const save = useMutation({
    mutationFn: () =>
      Api.updateProfile({
        full_name: name.trim() || null,
        github_username: github.trim() || null,
        postal_code: postal.trim() || null,
        research_consent: consent,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      await refreshMe();
    },
  });

  if (profile.isLoading) return <Screen><Loading /></Screen>;
  const p = profile.data;
  const target = careers.data?.find((c) => c.uri === p?.target_occupation_uri);

  return (
    <Screen>
      {profile.error && <ErrorBox error={profile.error} onRetry={() => profile.refetch()} />}
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{p?.full_name || 'Your profile'}</Text>
        <P muted>{user?.email}</P>
        <Row style={{ flexWrap: 'wrap' }}>
          {user && <Badge tone="gold" label={ROLE_LABEL[user.role]} />}
          {p?.riasec_code && <Badge label={`Interests ${p.riasec_code}`} />}
          {target && <Badge tone="missing" label={`Target: ${target.display_name}`} />}
        </Row>
        {user?.role === 'student' && (
          <Button small title="Retake interest check / change target" icon="refresh" variant="ghost" onPress={() => router.push('/onboarding')} />
        )}
      </Card>

      <Card>
        <H2>Details</H2>
        <Field label="Full name" value={name} onChangeText={setName} />
        <Field label="GitHub username" value={github} onChangeText={setGithub} autoCapitalize="none" autoCorrect={false} />
        <Field
          label="Postal code"
          value={postal}
          onChangeText={(t) => setPostal(t.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={5}
          hint="Approximate area only (e.g. 10250 Nugegoda). Used to show distances in Peer help."
        />
        <Row style={{ justifyContent: 'space-between' }}>
          <P style={{ flex: 1 }}>I agree that my anonymised data may be used in the SkillPath LK research study</P>
          <Switch value={consent} onValueChange={setConsent} trackColor={{ true: colors.primary }} />
        </Row>
        {save.error && <ErrorBox error={save.error} />}
        {save.isSuccess && !save.isPending && <Badge tone="have" label="Saved" />}
        <Button title="Save" icon="save-outline" onPress={() => save.mutate()} loading={save.isPending} />
      </Card>

      <Card>
        <H2>App</H2>
        <P small muted>Server: {getServer()}</P>
        {stats.data && (
          <P small muted>
            Knowledge graph: {Object.entries(stats.data).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(' · ')}
          </P>
        )}
        <Divider />
        <Button title="Change server address" variant="ghost" icon="server-outline" onPress={() => router.push('/server')} />
        <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={signOut} />
      </Card>
      <P small muted style={{ textAlign: 'center' }}>
        SkillPath LK · Faculty of Computing, USJ{'\n'}Skills data: ESCO v1.2 (European Commission), O*NET 30.3
      </P>
    </Screen>
  );
}
