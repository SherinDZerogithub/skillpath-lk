import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { ProfileSkill } from '@/api/types';
import { SOURCE_LABEL } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorBox, H2, Loading, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function Skills() {
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const remove = useMutation({
    mutationFn: Api.removeSkill,
    onSuccess: () => qc.invalidateQueries(),
  });

  // One row per skill; a skill found in several sources shows all of them.
  const grouped = useMemo(() => {
    const m = new Map<string, { uri: string; label: string; sources: ProfileSkill[] }>();
    for (const s of profile.data?.skills ?? []) {
      if (!s.confirmed) continue;
      const g = m.get(s.skill_uri) ?? { uri: s.skill_uri, label: s.label, sources: [] };
      g.sources.push(s);
      m.set(s.skill_uri, g);
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [profile.data]);

  const confirmRemove = (uri: string, label: string) =>
    Alert.alert('Remove skill?', `${label} will be removed from your profile and your roadmap will update.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(uri) },
    ]);

  return (
    <Screen refreshing={profile.isRefetching} onRefresh={() => profile.refetch()}>
      <Card>
        <H2>Find skills automatically</H2>
        <P muted small>SkillPath reads your evidence, suggests ESCO skills, and you choose which ones to keep.</P>
        <SourceButton icon="logo-github" title="From GitHub" body="Languages, topics and READMEs of your public repositories" onPress={() => router.push('/import/github')} />
        <SourceButton icon="logo-linkedin" title="From LinkedIn" body="Paste your profile text, or upload your data export / profile PDF" onPress={() => router.push('/import/linkedin')} />
        <SourceButton icon="document-text-outline" title="From a certificate" body="PDF certificate up to 5 MB" onPress={() => router.push('/import/certificate')} />
        <Button title="Add a skill manually" icon="add" variant="ghost" onPress={() => router.push('/add-skill')} />
      </Card>

      <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <H2>Confirmed skills</H2>
        <Badge tone="have" label={`${grouped.length}`} />
      </Row>
      {profile.isLoading && <Loading />}
      {profile.error && <ErrorBox error={profile.error} onRetry={() => profile.refetch()} retrying={profile.isRefetching} />}
      {remove.error && <ErrorBox error={remove.error} />}
      {profile.data && grouped.length === 0 && (
        <Empty icon="ribbon-outline" title="No skills yet" body="Import from GitHub, LinkedIn or a certificate, or add skills yourself." />
      )}
      {grouped.map((g) => (
        <Card key={g.uri} style={{ paddingVertical: 12 }}>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{g.label}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {g.sources.map((s) => <Badge key={s.source} label={SOURCE_LABEL[s.source] ?? s.source} tone={s.source === 'manual' ? 'optional' : 'have'} />)}
              </View>
              {g.sources.find((s) => s.evidence_text) && (
                <P small muted>“{g.sources.find((s) => s.evidence_text)!.evidence_text}”</P>
              )}
            </View>
            <Pressable onPress={() => confirmRemove(g.uri, g.label)} hitSlop={10} accessibilityLabel={`Remove ${g.label}`}>
              <Ionicons name="trash-outline" size={20} color={colors.muted} />
            </Pressable>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}

function SourceButton({ icon, title, body, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; body: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: pressed ? colors.primarySoft : colors.bg })}
    >
      <Ionicons name={icon} size={26} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', fontSize: 15, color: colors.text }}>{title}</Text>
        <Text style={{ fontSize: 12, color: colors.muted }}>{body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}
