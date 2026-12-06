import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router, Tabs } from 'expo-router';
import { useEffect, useRef } from 'react';
import type { ColorValue } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import type { IconName } from '@/ui/components';
import { colors } from '@/ui/theme';

const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} size={size} color={typeof color === "string" ? color : undefined} />;

export default function TabsLayout() {
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile, enabled: !!user });

  // First sign-in: students without an interest code or target career go through onboarding once.
  const sent = useRef(false);
  useEffect(() => {
    const p = profile.data;
    if (!sent.current && isStudent && p && !p.riasec_code && !p.target_occupation_uri) {
      sent.current = true;
      router.push('/onboarding');
    }
  }, [profile.data, isStudent]);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '700' },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="skills" options={{ title: 'My skills', tabBarIcon: icon('ribbon-outline') }} />
      <Tabs.Screen name="careers" options={{ title: 'Careers', tabBarIcon: icon('compass-outline') }} />
      <Tabs.Screen name="marketplace" options={{ title: 'Peer help', tabBarIcon: icon('people-outline') }} />
      <Tabs.Screen
        name="review"
        options={{ title: 'Review', tabBarIcon: icon('shield-checkmark-outline'), href: user?.role === 'cgu' ? undefined : null }}
      />
      <Tabs.Screen
        name="admin"
        options={{ title: 'IT Admin', tabBarIcon: icon('settings-outline'), href: user?.role === 'it_admin' ? undefined : null }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
