import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { Button, Card, Empty, Loading, P, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

function RootStack() {
  const { ready, bootError, retry, signOut, user } = useAuth();
  const pathname = usePathname();
  if (!ready) {
    return (
      <Screen scroll={false}>
        <Loading label="Starting SkillPath LK…" />
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1 }}>
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: colors.onPrimary,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={!user}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="verify" options={{ title: 'Enter your code' }} />
      </Stack.Protected>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ title: 'Set up your profile' }} />
        <Stack.Screen name="add-skill" options={{ title: 'Add a skill', presentation: 'modal' }} />
        <Stack.Screen name="import/[source]" options={{ title: 'Import skills' }} />
        <Stack.Screen name="career" options={{ title: 'Career' }} />
        <Stack.Screen name="suggest-resource" options={{ title: 'Suggest a resource', presentation: 'modal' }} />
        <Stack.Screen name="listing/new" options={{ title: 'Offer a session' }} />
        <Stack.Screen name="listing/[id]" options={{ title: 'Session' }} />
        <Stack.Screen name="chat/[id]" options={{ title: 'Conversation' }} />
        <Stack.Screen name="cgu-add" options={{ title: 'Add evidence' }} />
      </Stack.Protected>
      <Stack.Screen name="server" options={{ title: 'Server address' }} />
    </Stack>
    {bootError && pathname !== '/server' && (
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
        <Screen>
          <Card>
            <Empty icon="cloud-offline-outline" title="Can't reach SkillPath" body="Check your internet connection. If you're using a local server, make sure it's running." />
            <P muted small>{bootError}</P>
            <Button title="Try again" icon="refresh" onPress={() => void retry()} loading={!ready} />
            <Button title="Change server address" variant="secondary" icon="server-outline" onPress={() => router.push('/server')} />
            <Button title="Sign out" variant="ghost" onPress={() => void signOut()} />
          </Card>
        </Screen>
      </View>
    )}
    </View>
  );
}

export default function RootLayout() {
  const [qc] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }),
  );
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <StatusBar style="light" />
          <RootStack />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
