import { useMutation } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import * as Api from '@/api/endpoints';
import { Button, ErrorBox, Field, H2, P, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function SuggestResource() {
  const { uri, label } = useLocalSearchParams<{ uri: string; label: string }>();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [why, setWhy] = useState('');
  const submit = useMutation({
    mutationFn: () => Api.suggestResource({ title: title.trim(), url: url.trim(), skill_uri: uri, why: why.trim() || undefined }),
    onSuccess: () => router.back(),
  });

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Suggest a resource' }} />
      <H2>Suggest a resource for {label}</H2>
      <P muted small>A CGU reviewer checks your suggestion before it appears to students.</P>
      <Field label="Resource name" value={title} onChangeText={setTitle} maxLength={300} autoCapitalize="sentences" />
      <Field label="Link" value={url} onChangeText={setUrl} maxLength={500} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://" />
      <Field label="Why is this useful? (optional)" value={why} onChangeText={setWhy} maxLength={500} multiline />
      {submit.error && <ErrorBox error={submit.error} />}
      <Button title="Send suggestion" loading={submit.isPending} disabled={!title.trim() || !url.trim()} onPress={() => submit.mutate()} />
      <Text style={{ color: colors.muted, fontSize: 12 }}>Suggestions stay pending until approved.</Text>
    </Screen>
  );
}
