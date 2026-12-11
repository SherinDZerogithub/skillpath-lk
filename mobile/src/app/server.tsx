import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { checkServer, DEFAULT_SERVER, getServer, normaliseServer, setServer } from '@/api/client';
import type { Health } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { isProduction } from '@/lib/config';
import { Badge, Button, Card, ErrorBox, Field, H2, P, Row, Screen } from '@/ui/components';

type Outcome = 'tested' | 'saved' | 'cancelled' | 'switched';

/** Ask a signed-in student before switching servers, because their account belongs to the current one. */
function confirmSwitch(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      'Switch server?',
      "You'll be signed out, because your account belongs to the current server.",
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Switch and sign out', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export default function ServerScreen() {
  const qc = useQueryClient();
  const { user, signOut } = useAuth();
  const [url, setUrl] = useState(getServer());

  const test = useMutation({
    mutationFn: async (candidate: string): Promise<{ health: Health; address: string; outcome: Outcome }> => {
      // Test first; nothing is saved and no token is sent unless the address really is a SkillPath server.
      const health = await checkServer(candidate);
      const address = normaliseServer(candidate);
      if (address === getServer()) return { health, address, outcome: 'tested' };
      if (user) {
        if (!(await confirmSwitch())) return { health, address, outcome: 'cancelled' };
        await setServer(address);
        await signOut();
        qc.clear();
        router.replace('/sign-in');
        return { health, address, outcome: 'switched' };
      }
      await setServer(address);
      return { health, address, outcome: 'saved' };
    },
    onSuccess: ({ address }) => setUrl(address),
  });

  const empty = !url.trim();
  const matchesSaved = normaliseServer(url) === getServer();
  const outcome = test.data?.outcome;

  return (
    <Screen>
      <Card>
        <H2>Where is the SkillPath backend?</H2>
        {isProduction ? (
          // checkServer/setServer refuse http:// here, so the error box shows the https-only message.
          <P muted small>Enter the server&apos;s https:// address. Only secure (https://) servers can be used in this version of the app.</P>
        ) : (
          <P muted small>
            Android emulator on the same PC as Docker: http://10.0.2.2:18000{'\n'}
            Real phone on the same Wi-Fi: http://&lt;your PC&apos;s IP&gt;:18000 (run ipconfig on Windows and use the IPv4 address){'\n'}
            A deployed server: its https:// address.
          </P>
        )}
        <Field
          label="Server address"
          value={url}
          onChangeText={(t) => {
            setUrl(t);
            if (!test.isPending) test.reset();
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Row>
          <Button
            title={matchesSaved ? 'Test' : 'Test & save'}
            icon="pulse-outline"
            onPress={() => test.mutate(url)}
            loading={test.isPending}
            disabled={empty}
            style={{ flex: 1 }}
          />
          <Button title="Reset" variant="ghost" onPress={() => { setUrl(DEFAULT_SERVER); test.reset(); }} />
        </Row>
        {test.isSuccess && (
          <Row>
            <Badge tone="gold" label="Connected" />
            <P small muted>Graph backend: {test.data.health.graph_backend}</P>
          </Row>
        )}
        {outcome === 'cancelled' && <P small muted>Not switched. The app is still using {getServer()}.</P>}
        {test.error && (
          <>
            <ErrorBox error={test.error} />
            <P small muted>Not saved. The app is still using {getServer()}.</P>
          </>
        )}
        {(outcome === 'tested' || outcome === 'saved') && (
          <Button
            title="Done"
            variant="secondary"
            onPress={() => {
              qc.invalidateQueries();
              if (router.canGoBack()) router.back();
              else router.replace(user ? '/' : '/sign-in');
            }}
          />
        )}
        <P muted small>Saved address: {normaliseServer(getServer())}</P>
      </Card>
    </Screen>
  );
}
