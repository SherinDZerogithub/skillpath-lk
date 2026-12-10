import { useMutation } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import { Button, Field, H2, P, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

// Same limits as web components/SuggestResource.tsx and backend ResourceSuggestionIn.
const TITLE_MAX = 300;
const URL_MAX = 500;
const WHY_MAX = 500;

export default function SuggestResource() {
  const { uri, label } = useLocalSearchParams<{ uri: string; label: string }>();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [why, setWhy] = useState('');
  const submit = useMutation({
    mutationFn: () => Api.suggestResource({ title: title.trim(), url: url.trim(), skill_uri: uri, why: why.trim() || undefined }),
  });

  const link = url.trim();
  const linkOk = /^https?:\/\/\S+$/i.test(link);
  const canSend = !!title.trim() && linkOk && !submit.isPending;
  // Editing after an error clears it, so the next message is about the new input.
  const edit = (set: (v: string) => void) => (v: string) => { set(v); if (submit.isError) submit.reset(); };

  if (submit.isSuccess) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Suggest a resource' }} />
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: colors.haveSoft, padding: 12, borderRadius: 10 }}>
          <Text style={{ color: colors.have, fontWeight: '700' }}>Thanks! The Career Guidance Unit will review it.</Text>
        </View>
        <Button title="Done" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Suggest a resource' }} />
      <H2>Suggest a resource for {label}</H2>
      <P muted small>A CGU reviewer checks your suggestion before it appears to students.</P>
      <Field label="Title" value={title} onChangeText={edit(setTitle)} maxLength={TITLE_MAX} autoCapitalize="sentences" />
      <Field
        label="Link"
        value={url}
        onChangeText={edit(setUrl)}
        maxLength={URL_MAX}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="https://"
        hint={link && !linkOk ? 'The link must start with https:// or http://' : undefined}
      />
      <Field label="Why is it useful? (optional)" value={why} onChangeText={edit(setWhy)} maxLength={WHY_MAX} multiline />
      {submit.error && <Text accessibilityRole="alert" style={{ color: colors.missing }}>{submit.error.message}</Text>}
      <Button title="Send suggestion" loading={submit.isPending} disabled={!canSend} onPress={() => submit.mutate()} />
    </Screen>
  );
}
