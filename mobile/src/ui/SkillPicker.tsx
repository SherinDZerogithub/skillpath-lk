import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Skill } from '@/api/types';
import { Field, P } from './components';
import { colors } from './theme';

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Search the ESCO skills in the knowledge graph and pick one. */
export function SkillPicker({ onPick, label = 'Search ESCO skills', exclude }: {
  onPick: (s: Skill) => void; label?: string; exclude?: Set<string>;
}) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim());
  const res = useQuery({ queryKey: ['skill-search', dq], queryFn: () => Api.searchSkills(dq), enabled: dq.length >= 2 });
  const rows = (res.data ?? []).filter((s) => !exclude?.has(s.uri)).slice(0, 25);

  return (
    <View style={{ gap: 8 }}>
      <Field label={label} placeholder="e.g. Python, SQL, unit testing" value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" />
      {res.isFetching && <ActivityIndicator color={colors.primary} />}
      {res.error && <P small style={{ color: colors.missing }}>{(res.error as Error).message}</P>}
      {dq.length >= 2 && !res.isFetching && rows.length === 0 && !res.error && <P muted small>No ESCO skill matches “{dq}”.</P>}
      {rows.map((s) => (
        <Pressable
          key={s.uri}
          onPress={() => {
            onPick(s);
            setQ('');
          }}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10,
            backgroundColor: pressed ? colors.primarySoft : colors.card, borderWidth: 1, borderColor: colors.border,
          })}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, color: colors.text }}>{s.label}</Text>
            {!!s.skill_type && <Text style={{ fontSize: 12, color: colors.muted }}>{s.skill_type}</Text>}
          </View>
        </Pressable>
      ))}
    </View>
  );
}
