import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { getServer } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { AvatarColour, Profile, PublicConfig } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { useConfig } from '@/lib/config';
import { downloadMyData } from '@/lib/exportData';
import { registerProfileForm } from '@/lib/unsavedProfile';
import { type DetailsDraft, detailsErrors, MAX_NAME_LENGTH, normaliseDetails } from '@/lib/profileDetails';
import { Avatar, Badge, Button, Card, Divider, ErrorBox, Field, H2, Loading, P, Row, Screen } from '@/ui/components';
import { consentPatch, hasCurrentConsent, ResearchConsent } from '@/ui/ResearchConsent';
import { avatarColours, colors } from '@/ui/theme';

const ROLE_LABEL = { student: 'Student', cgu: 'Career Guidance Unit', researcher: 'Researcher', it_admin: 'IT Admin' } as const;

export default function ProfileTab() {
  const { user, signOut, signOutDeleted } = useAuth();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const stats = useQuery({ queryKey: ['graph-stats'], queryFn: Api.graphStats, staleTime: 10 * 60_000 });
  const config = useConfig();

  const [deleteText, setDeleteText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const removeAccount = useMutation({
    mutationFn: () => Api.deleteAccount(deleteText),
    // Clears the token and the query cache; with no user the root stack's guard lands on /sign-in,
    // which then shows "Your account was deleted."
    onSuccess: () => signOutDeleted(),
  });
  const exportData = useMutation({ mutationFn: downloadMyData });
  const runExport = () => { if (!exportData.isPending) exportData.mutate(); };
  const confirmRemoveAccount = () =>
    Alert.alert(
      'Delete your account?',
      "This permanently deletes your profile, skills, goal progress, listings and sessions. This can't be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Permanently delete', style: 'destructive', onPress: () => removeAccount.mutate() },
      ],
    );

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
          {user && <Badge tone="optional" label={ROLE_LABEL[user.role]} />}
          {p?.riasec_code && <Badge label={`Interests ${p.riasec_code}`} />}
          {target && <Badge tone="goal" label={`Goal: ${target.display_name}`} />}
        </Row>
        {user?.role === 'student' && (
          <Button small title="Retake interest check / change target" icon="refresh" variant="ghost" onPress={() => router.push('/onboarding')} />
        )}
      </Card>

      <DetailsCard profile={p} config={config.data} />

      <Card>
        <H2>Your data</H2>
        <P small muted>Everything SkillPath stores about you: profile, skills and where they were found, goal progress, listings, sessions with messages, and reports you've sent.</P>
        {exportData.error && (
          <View accessibilityRole="alert" style={{ gap: 6 }}>
            <Text style={{ color: colors.missing }}>{exportData.error.message || "We couldn't prepare your data file. Please try again."}</Text>
            <Button title="Retry" small variant="ghost" icon="refresh" onPress={runExport} style={{ alignSelf: 'flex-start' }} />
          </View>
        )}
        <Button title="Download my data" icon="download-outline" variant="secondary" loading={exportData.isPending} disabled={exportData.isPending} onPress={runExport} />
      </Card>
      {user?.role === 'student' && <Card style={{ borderColor: colors.missing, backgroundColor: colors.missingSoft }}>
        <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '800', color: colors.missing }}>Delete my account</Text>
        <P small muted>This permanently deletes your profile, skills, goal progress, listings and sessions. Messages you sent are removed from other students' chats. If you gave research consent, data already anonymised for the study can't be taken back. This can't be undone.</P>
        {!confirmDelete ? <Button title="Delete my account" variant="danger" onPress={() => setConfirmDelete(true)} /> : <>
          <P small>Download your data first from Your data above.</P>
          <Field label="Type DELETE to confirm" value={deleteText} onChangeText={(t) => { setDeleteText(t); removeAccount.reset(); }} autoCapitalize="characters" autoCorrect={false} autoComplete="off" />
          {removeAccount.error && <Text accessibilityRole="alert" style={{ color: colors.missing }}>{removeAccount.error.message}</Text>}
          <Button title="Permanently delete" variant="danger" disabled={deleteText !== 'DELETE' || removeAccount.isPending} loading={removeAccount.isPending} onPress={confirmRemoveAccount} />
          <Button title="Cancel" variant="ghost" disabled={removeAccount.isPending} onPress={() => { setConfirmDelete(false); setDeleteText(''); removeAccount.reset(); }} />
        </>}
      </Card>}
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

const SAVED_NOTICE_MS = 3000;

/** Display name, avatar, GitHub username, postal code and research consent, with one Save/Discard bar. */
function DetailsCard({ profile, config }: { profile: Profile | undefined; config: PublicConfig | undefined }) {
  const { refreshMe } = useAuth();
  const qc = useQueryClient();
  // Only the fields the student has edited live here; the rest always show the server's value. So a refetch
  // (screen focus, an avatar change, another save) never overwrites what they are typing.
  const [draft, setDraft] = useState<Partial<DetailsDraft>>({});
  const [consentDraft, setConsentDraft] = useState<boolean | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const saved: DetailsDraft = {
    name: profile?.full_name ?? '',
    github: profile?.github_username ?? '',
    postal: profile?.postal_code ?? '',
  };
  const values: DetailsDraft = { ...saved, ...draft };
  const consent = consentDraft ?? hasCurrentConsent(profile, config);
  const next = normaliseDetails(values);
  const before = normaliseDetails(saved);
  const changedKeys = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== before[k]);
  // Only send consent when the student changed it, so a name or postal-code save never touches it.
  const consentChange = consentPatch(consent, profile, config);
  const changed = changedKeys.length > 0 || 'research_consent' in consentChange;
  // Only judge fields being changed: an old stored value the student isn't touching must not block a save.
  const allErrors = detailsErrors(values);
  const errors = {
    name: changedKeys.includes('full_name') ? allErrors.name : undefined,
    github: changedKeys.includes('github_username') ? allErrors.github : undefined,
    postal: changedKeys.includes('postal_code') ? allErrors.postal : undefined,
  };
  const invalid = !!(errors.name || errors.github || errors.postal);

  const save = useMutation({
    mutationFn: (vars: { body: Parameters<typeof Api.updateProfile>[0]; sent: Partial<DetailsDraft>; consentSent: boolean | null }) =>
      Api.updateProfile(vars.body),
    onSuccess: async (_data, { body, sent, consentSent }) => {
      // Only what these fields feed, not the whole app: the profile and the signed-in user (name), plus
      // Peer help distances when the postal code changed.
      await qc.invalidateQueries({ queryKey: ['profile'] });
      await refreshMe();
      if ('postal_code' in body) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['listings'] }),
          qc.invalidateQueries({ queryKey: ['marketplace-location'] }),
        ]);
      }
      // Drop the drafts that were saved, but keep anything typed while the save was in flight.
      setDraft((d) => {
        const rest = { ...d };
        for (const k of Object.keys(sent) as (keyof DetailsDraft)[]) if (rest[k] === sent[k]) delete rest[k];
        return rest;
      });
      setConsentDraft((c) => (c === consentSent ? null : c));
      setJustSaved(true);
    },
  });
  // "Saved" for about 3 seconds, then back to "Everything is saved.".
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), SAVED_NOTICE_MS);
    return () => clearTimeout(t);
  }, [justSaved]);
  const edit = (field: keyof DetailsDraft, value: string) => {
    setDraft((d) => ({ ...d, [field]: value }));
    setJustSaved(false);
    if (save.error) save.reset();
  };
  const submit = () => {
    if (!changed || invalid || save.isPending) return;
    save.mutate({
      body: { ...Object.fromEntries(changedKeys.map((k) => [k, next[k]])), ...consentChange },
      sent: draft,
      consentSent: consentDraft,
    });
  };
  const discard = () => {
    setDraft({});
    setConsentDraft(null);
    save.reset();
  };
  // Lets the tab bar warn before switching away with unsaved changes (see (tabs)/_layout.tsx).
  const discardRef = useRef(discard);
  useEffect(() => { discardRef.current = discard; });
  useEffect(() => registerProfileForm(changed, () => discardRef.current()), [changed]);
  // The server's "We don't recognise that postal code" belongs under the field, not at the bottom of the card.
  const serverPostalError = save.error && /postal code/i.test(save.error.message) ? save.error.message : undefined;
  const avatar = useMutation({
    mutationFn: (avatar_colour: AvatarColour) => Api.updateProfile({ avatar_colour }),
    onMutate: async (avatar_colour) => {
      await qc.cancelQueries({ queryKey: ['profile'] });
      const previous = qc.getQueryData<Profile>(['profile']);
      if (previous) qc.setQueryData(['profile'], { ...previous, avatar_colour });
      return { previous };
    },
    onError: (_error, _colour, context) => {
      if (context?.previous) qc.setQueryData(['profile'], context.previous);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['profile'] });
      // Your avatar also shows on your own listings and in your chats.
      for (const key of ['listings', 'my-listings', 'listing', 'requests']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const shownName = values.name.trim().split(/\s+/)[0] || 'A SkillPath student';

  return (
    <Card>
      <H2>Details</H2>
      <Field
        label="Display name"
        value={values.name}
        onChangeText={(t) => edit('name', t)}
        maxLength={MAX_NAME_LENGTH}
        autoCapitalize="words"
        autoComplete="name"
        error={errors.name}
        hint="Other students see the first word of this. Leave it empty to appear as 'A SkillPath student'."
      />
      <P small muted>This is how you appear in SkillPath. Other students see your first name, faculty and avatar colour on peer sessions. Never your e-mail.</P>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar name={shownName} colour={profile?.avatar_colour} size={56} />
        <View style={{ flex: 1, gap: 6 }}>
          <P small muted>Avatar colour</P>
          <View accessibilityRole="radiogroup" accessibilityLabel="Avatar colour" style={{ flexDirection: 'row', gap: 12 }}>
            {(Object.keys(avatarColours) as AvatarColour[]).map((colour) => {
              const checked = (profile?.avatar_colour ?? 'sun') === colour;
              return (
                <Pressable key={colour} accessibilityRole="radio" accessibilityLabel={avatarColours[colour].name} accessibilityState={{ checked }}
                  hitSlop={7} onPress={() => { if (!checked) avatar.mutate(colour); }}
                  style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: avatarColours[colour].bg, borderWidth: checked ? 3 : 0, borderColor: colors.text }} />
              );
            })}
          </View>
        </View>
      </View>
      {avatar.error && <Text accessibilityRole="alert" style={{ color: colors.missing, fontSize: 13 }}>Couldn't save the colour: {avatar.error.message}</Text>}
      <P small muted>Preview: {shownName}{profile?.faculty ? ` · ${profile.faculty}` : ''}</P>
      <Field
        label="GitHub username"
        value={values.github}
        onChangeText={(t) => edit('github', t)}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        keyboardType="url"
        placeholder="your-username"
        error={errors.github}
        hint="Used when you scan your repositories for skills. You can paste your github.com link."
      />
      <Field
        label="Postal code"
        value={values.postal}
        onChangeText={(t) => edit('postal', t.replace(/\D/g, ''))}
        keyboardType="number-pad"
        maxLength={5}
        error={errors.postal ?? serverPostalError}
        hint="Approximate area only (e.g. 10250 Nugegoda). Used to show distances in Peer help."
      />
      <ResearchConsent
        profile={profile}
        config={config}
        value={consent}
        onChange={(value) => { setConsentDraft(value); if (save.error) save.reset(); }}
        label="Research consent. My anonymised data may be used in the final-year research evaluation at the University of Sri Jayewardenepura. You can withdraw at any time."
      />
      {save.error && !serverPostalError && <ErrorBox error={save.error} />}
      <View accessibilityLiveRegion="polite">
        <P small muted>
          {save.isPending ? 'Saving…' : changed ? 'You have unsaved changes.' : justSaved ? 'Saved' : 'Everything is saved.'}
        </P>
      </View>
      <Row>
        <Button title="Save changes" icon="save-outline" onPress={submit} loading={save.isPending} disabled={!changed || invalid || save.isPending} style={{ flex: 1 }} />
        <Button title="Discard" variant="ghost" onPress={discard} disabled={!changed || save.isPending} />
      </Row>
    </Card>
  );
}
