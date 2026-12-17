import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { formulasFor, getLevelSeen, levelFor, pointsFor, setLevelSeen, withArticle, type PointInputs } from '@/lib/levels';
import { Button, Progress } from '@/ui/components';
import { colors, radius, space } from '@/ui/theme';

const EVIDENCE_SOURCES = ['github', 'linkedin', 'certificate'];

/**
 * The same inputs as web Profile.tsx: distinct evidence-backed skills, completed milestones of the
 * current goal, completed peer sessions, and whether a goal is picked. Shares query keys with the
 * Career and Peer help screens, so marking a skill done or finishing a session updates it.
 */
export function useLevel() {
  const { user } = useAuth();
  const student = user?.role === 'student';
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile, enabled: student });
  const target = profile.data?.target_occupation_uri ?? null;
  const milestones = useQuery({ queryKey: ['milestones', target], queryFn: () => Api.getMilestones(target!), enabled: student && !!target });
  const requests = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests, enabled: student });

  const p = profile.data;
  const inputs: PointInputs = {
    evidenceSkills: p ? new Set(p.skills.filter((s) => EVIDENCE_SOURCES.includes(s.source)).map((s) => s.skill_uri)).size : 0,
    roadmapDone: target && milestones.data ? Object.values(milestones.data).filter((v) => v === 'completed').length : 0,
    sessionsDone: requests.data?.filter((r) => r.status === 'completed').length ?? 0,
    hasGoal: !!target,
  };
  const { total, parts } = pointsFor(inputs);
  // Like the web: a failed milestones or requests load counts as 0 rather than hiding the card.
  const ready = profile.isSuccess && (!target || milestones.isSuccess || milestones.isError) && (requests.isSuccess || requests.isError);
  return { student, ready, inputs, total, parts, level: levelFor(total), refetch: () => { void milestones.refetch(); void requests.refetch(); } };
}

/**
 * Calls onLevelUp once when the student reaches a higher level than the last one seen on this phone.
 * The first time (nothing stored yet) the current level is stored silently.
 */
export function useLevelUpCelebration(lv: ReturnType<typeof useLevel>, onLevelUp: (message: string) => void) {
  const { user } = useAuth();
  const handled = useRef<string | null>(null);
  const cb = useRef(onLevelUp);
  useEffect(() => { cb.current = onLevelUp; }, [onLevelUp]);   // declared first, so it runs before the effect below
  const userId = user?.id;
  const { index, name } = lv.level;
  useEffect(() => {
    if (!lv.ready || !lv.student || userId == null) return;
    const key = `${userId}:${index}`;
    if (handled.current === key) return;
    handled.current = key;
    void (async () => {
      const seen = await getLevelSeen(userId);
      if (seen !== null && index > seen) cb.current(`Level up! You're now ${withArticle(name)}`);
      if (seen !== index) await setLevelSeen(userId, index);
    })();
  }, [lv.ready, lv.student, userId, index, name]);
}

export function LevelCard({ lv }: { lv: ReturnType<typeof useLevel> }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const { level, total, parts, inputs } = lv;
  const formulas = formulasFor(inputs, parts);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Level ${level.index}, ${level.name}, ${total} points. ${level.next ? `${level.toNext} points to ${level.next.name}.` : 'Top level reached.'} Shows how you earn points.`}
        style={({ pressed }) => [{ backgroundColor: colors.goldSoft, borderColor: colors.gold, borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: space.sm }, pressed && { opacity: 0.85 }]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{level.index}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.progress }}>Level {level.index} · {total} points</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{level.name}</Text>
            {level.next ? (
              <>
                <Progress value={level.progress} color={colors.gold} />
                <Text style={{ fontSize: 12, color: colors.muted }}>{level.toNext} points to {level.next.name}</Text>
              </>
            ) : <Text style={{ fontSize: 12, color: colors.muted }}>Top level reached</Text>}
          </View>
        </View>
      </Pressable>
      {total === 0 && (
        <Button small variant="ghost" icon="logo-github" title="Import a skill from GitHub to earn your first points" onPress={() => router.push('/import/github')} />
      )}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View accessibilityViewIsModal style={{ backgroundColor: colors.card, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.md }}>
          <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>How you earn points</Text>
          {parts.map((part, i) => (
            <View key={part.label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
              <Text style={{ flex: 1, color: colors.text }}>{part.label}:</Text>
              <Text style={{ fontWeight: '700', color: colors.text }}>{formulas[i]}</Text>
            </View>
          ))}
          <Text style={{ fontSize: 12, color: colors.muted }}>Skills you type in yourself don't earn points, but they still count toward your career match.</Text>
          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm }}>
            <Text style={{ textAlign: 'right', fontWeight: '800', color: colors.text }}>Total: {total} points</Text>
          </View>
          <Button title="Close" variant="secondary" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}
