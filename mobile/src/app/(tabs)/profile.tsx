import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Share, Switch, Text, TextInput, View } from 'react-native';
import * as Linking from 'expo-linking';

import { getServer } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { AvatarColour } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { Avatar, Badge, Button, Card, Divider, ErrorBox, Field, H2, Loading, P, Row, Screen } from '@/ui/components';
import { avatarColours, colors } from '@/ui/theme';

const ROLE_LABEL = { student: 'Student', cgu: 'Career Guidance Unit', it_admin: 'IT Admin' } as const;

export default function ProfileTab() {
  const { user, signOut, refreshMe } = useAuth();
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const stats = useQuery({ queryKey: ['graph-stats'], queryFn: Api.graphStats, staleTime: 10 * 60_000 });
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });

  const [name, setName] = useState('');
  const [github, setGithub] = useState('');
  const [postal, setPostal] = useState('');
  const [consent, setConsent] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!profile.data) return;
    setName(profile.data.full_name ?? '');
    setGithub(profile.data.github_username ?? '');
    setPostal(profile.data.postal_code ?? '');
    setConsent(profile.data.research_consent && (!config.data || profile.data.research_consent_version === config.data.research_consent_version));
  }, [profile.data, config.data?.research_consent_version]);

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
  const avatar = useMutation({
    mutationFn: (avatar_colour: AvatarColour) => Api.updateProfile({ avatar_colour }),
    onMutate: async (avatar_colour) => {
      await qc.cancelQueries({ queryKey: ['profile'] });
      const previous = qc.getQueryData<typeof profile.data>(['profile']);
      if (previous) qc.setQueryData(['profile'], { ...previous, avatar_colour });
      return { previous };
    },
    onError: (_error, _colour, context) => {
      if (context?.previous) qc.setQueryData(['profile'], context.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
  const removeAccount = useMutation({
    mutationFn: Api.deleteAccount,
    onSuccess: async () => {
      await signOut();
      Alert.alert('Account deleted', 'Your account has been deleted.');
      router.replace('/sign-in');
    },
  });

  if (profile.isLoading) return <Screen><Loading /></Screen>;
  const p = profile.data;
  const target = careers.data?.find((c) => c.uri === p?.target_occupation_uri);

  return (
    <Screen>
      {profile.error && <ErrorBox error={profile.error} onRetry={() => profile.refetch()} />}
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{p?.full_name?.trim().split(/\s+/)[0] || 'A SkillPath student'}</Text>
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
        <Field label="Display name" value={name} onChangeText={setName} hint="Other students see the first word of this. Leave it empty to appear as 'A SkillPath student'." />
        <P small muted>This is how you appear in SkillPath. Other students see your first name, faculty and avatar colour on peer sessions. Never your e-mail.</P>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar name={name.trim().split(/\s+/)[0] || 'A SkillPath student'} colour={p?.avatar_colour} size={56} />
          <View style={{ flex: 1, gap: 6 }}>
            <P small muted>Avatar colour</P>
            <Row style={{ gap: 12 }}>
              {(Object.keys(avatarColours) as AvatarColour[]).map((colour) => (
                <Pressable key={colour} accessibilityRole="radio" accessibilityLabel={colour} accessibilityState={{ checked: (p?.avatar_colour ?? 'sun') === colour }}
                  onPress={() => avatar.mutate(colour)} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: avatarColours[colour].bg, borderWidth: (p?.avatar_colour ?? 'sun') === colour ? 3 : 0, borderColor: colors.text }} />
              ))}
            </Row>
          </View>
        </View>
        {avatar.error && <ErrorBox error={avatar.error} />}
        <P small muted>Preview: {name.trim().split(/\s+/)[0] || 'A SkillPath student'}{p?.faculty ? ` · ${p.faculty}` : ''}</P>
        <Field label="GitHub username" value={github} onChangeText={setGithub} autoCapitalize="none" autoCorrect={false} />
        <Field
          label="Postal code"
          value={postal}
          onChangeText={(t) => setPostal(t.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={5}
          hint="Approximate area only (e.g. 10250 Nugegoda). Used to show distances in Peer help."
        />
        {save.error && <P small style={{ color: colors.missing }}>{save.error instanceof Error ? save.error.message : String(save.error)}</P>}
        <View style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <P style={{ flex: 1 }}>Research consent. My anonymised data may be used in the final-year research evaluation at the University of Sri Jayewardenepura. You can withdraw at any time.</P>
            <Switch value={consent} disabled={!config.data?.research_info_url && !p?.research_consent} onValueChange={(value) => setConsent(config.data?.research_info_url ? value : false)} trackColor={{ true: colors.primary }} />
          </Row>
          {!!config.data?.research_info_url && <Button small title="Read the information sheet" variant="ghost" onPress={() => void Linking.openURL(config.data!.research_info_url!)} />}
          {!config.data?.research_info_url && <P small style={{ color: colors.gold }}>The research information sheet isn't available yet, so consent can't be given.</P>}
          {consent && p?.research_consent_at && <P small muted>You agreed on {new Date(p.research_consent_at).toLocaleDateString()} (information sheet {p.research_consent_version}).</P>}
          {!!p?.research_consent_version && p.research_consent_version !== config.data?.research_consent_version && !!config.data?.research_info_url && <P small style={{ color: colors.gold }}>The information sheet has changed. Please read it and confirm again.</P>}
        </View>
        {save.isSuccess && !save.isPending && <Badge tone="have" label="Saved" />}
        <Button title="Save" icon="save-outline" onPress={() => save.mutate()} loading={save.isPending} />
      </Card>

      <Card>
        <H2>Privacy and data</H2>
        <P small muted>Everything SkillPath stores about you: profile, skills and where they were found, goal progress, listings, sessions with messages, and reports you've sent.</P>
        <Button title="Download my data" icon="download-outline" variant="secondary" onPress={async () => {
          try { const data = await Api.exportProfile(); await Share.share({ title: 'SkillPath my data', message: JSON.stringify(data, null, 2) }); }
          catch (e) { Alert.alert('Could not export data', e instanceof Error ? e.message : String(e)); }
        }} />
      </Card>
      <Card>
        <H2>Delete my account</H2>
        <P small muted>This permanently deletes your profile, skills, goal progress, listings and sessions. Messages you sent are removed from other students' chats. If you gave research consent, data already anonymised for the study can't be taken back. This can't be undone.</P>
        {!confirmDelete ? <Button title="Delete my account" variant="danger" onPress={() => setConfirmDelete(true)} /> : <>
          <P small>Download your data first from Privacy and data above. Type DELETE to confirm.</P>
          <TextInput value={deleteText} onChangeText={setDeleteText} autoCapitalize="characters" placeholder="DELETE" style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, color: colors.text }} />
          {removeAccount.error && <ErrorBox error={removeAccount.error} />}
          <Button title="Permanently delete" variant="danger" disabled={deleteText !== 'DELETE'} loading={removeAccount.isPending} onPress={() => removeAccount.mutate()} />
          <Button title="Cancel" variant="ghost" onPress={() => { setConfirmDelete(false); setDeleteText(''); }} />
        </>}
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
