import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { DEFAULT_SERVER, getServer, normaliseServer, setServer } from '@/api/client';
import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { Badge, Button, Card, ErrorBox, Field, H2, P, Row, Screen } from '@/ui/components';

export default function ServerScreen() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [url, setUrl] = useState(getServer());
  const test = useMutation({
    mutationFn: async () => {
      await setServer(url);
      return Api.health();
    },
  });

  return (
    <Screen>
      <Card>
        <H2>Where is the SkillPath backend?</H2>
        <P muted small>
          Android emulator on the same PC as Docker: http://10.0.2.2:8000{'\n'}
          Real phone on the same Wi-Fi: http://&lt;your PC's IP&gt;:8000 (run ipconfig on Windows and use the IPv4 address){'\n'}
          A deployed server: its https:// address.
        </P>
        <Field label="Server address" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Row>
          <Button title="Test & save" icon="pulse-outline" onPress={() => test.mutate()} loading={test.isPending} style={{ flex: 1 }} />
          <Button title="Reset" variant="ghost" onPress={() => setUrl(DEFAULT_SERVER)} />
        </Row>
        {test.isSuccess && (
          <Row>
            <Badge tone="have" label="Connected" />
            <P small muted>Graph backend: {test.data.graph_backend}</P>
          </Row>
        )}
        {test.error && <ErrorBox error={test.error} />}
        {test.isSuccess && (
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
