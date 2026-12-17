import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router, Tabs } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert, type ColorValue } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { getOnboardingDismissed } from '@/lib/onboarding';
import { discardProfileChanges, profileHasUnsavedChanges } from '@/lib/unsavedProfile';
import { unreadCount, useSeenMessages } from '@/lib/seenMessages';
import type { IconName } from '@/ui/components';
import { colors } from '@/ui/theme';

const icon = (name: IconName) => {
  const TabIcon = ({ color, size }: { color: ColorValue; size: number }) =>
    <Ionicons name={name} size={size} color={typeof color === "string" ? color : undefined} />;
  return TabIcon;
};

export default function TabsLayout() {
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile, enabled: !!user });

  // Students without a career profile are sent to onboarding until they dismiss it on this device.
  const dismissed = useQuery({
    queryKey: ['onboarding-dismissed', user?.id],
    queryFn: () => getOnboardingDismissed(user!.id),
    enabled: isStudent && !!user?.id,
  });
  // Unread chats badge on Peer help. Shares the ['requests'] query (and its 20 s poll) with the sessions list.
  const requests = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests, enabled: isStudent, refetchInterval: 20_000 });
  const seen = useSeenMessages();
  // Waiting-items badge on Review. Shares the ['cgu-queue'] query with the Review screen, so approving an item there updates it.
  const queue = useQuery({ queryKey: ['cgu-queue'], queryFn: Api.reviewQueue, enabled: user?.role === 'cgu' });
  const waiting = user?.role === 'cgu' && queue.data
    ? queue.data.reports.length + queue.data.prerequisites.length + queue.data.salaries.length + queue.data.resources.length
    : 0;
  const unread = isStudent ? unreadCount(requests.data, seen.data) : 0;
  const sent = useRef<number | null>(null);
  useEffect(() => {
    const p = profile.data;
    const userId = user?.id;
    if (isStudent && userId && p && dismissed.data !== undefined &&
      !p.riasec_code && !p.target_occupation_uri && !dismissed.data && sent.current !== userId) {
      sent.current = userId;
      router.push('/onboarding');
    }
  }, [profile.data, isStudent, user?.id, dismissed.data]);

  return (
    <Tabs
      // Leaving Profile with unsaved details: ask first instead of switching tabs straight away.
      screenListeners={({ navigation, route }) => ({
        tabPress: (e) => {
          if (route.name === 'profile' || !profileHasUnsavedChanges()) return;
          e.preventDefault();
          Alert.alert('Discard changes?', "Your profile details haven't been saved.", [
            { text: 'Keep editing', style: 'cancel' },
            { text: 'Discard', style: 'destructive', onPress: () => { discardProfileChanges(); navigation.navigate(route.name); } },
          ]);
        },
      })}
      screenOptions={{
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: colors.onPrimary,
        headerTitleStyle: { fontWeight: '700' },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      {/* Reviewers and admins don't use a skill profile: hide the tab so they have five, not six. */}
      <Tabs.Screen name="skills" options={{ title: 'My skills', tabBarLabel: 'Skills', tabBarIcon: icon('ribbon-outline'), href: isStudent ? undefined : null }} />
      <Tabs.Screen name="careers" options={{ title: 'Careers', tabBarIcon: icon('compass-outline') }} />
      <Tabs.Screen
        name="marketplace"
        options={{
          title: 'Peer help',
          tabBarLabel: 'Peers',
          tabBarIcon: icon('people-outline'),
          tabBarBadge: unread > 0 ? unread : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.primary, color: colors.onPrimary },
          tabBarAccessibilityLabel: unread > 0 ? `Peer help, ${unread} ${unread === 1 ? 'conversation' : 'conversations'} with new messages` : undefined,
        }}
      />
      <Tabs.Screen
        name="review"
        options={{
          title: 'Review',
          tabBarIcon: icon('shield-checkmark-outline'),
          href: user?.role === 'cgu' ? undefined : null,
          tabBarBadge: waiting > 0 ? waiting : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.missing, color: colors.onPrimary },
          tabBarAccessibilityLabel: waiting > 0 ? `Review, ${waiting} waiting` : undefined,
        }}
      />
      <Tabs.Screen
        name="admin"
        options={{ title: 'IT Admin', tabBarIcon: icon('settings-outline'), href: user?.role === 'it_admin' ? undefined : null }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
