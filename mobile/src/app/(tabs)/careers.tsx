import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { pct } from '@/lib/format';
import { interestFit } from '@/lib/riasec';
import { Badge, Card, ErrorBox, Loading, P, Progress, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function Careers() {
  const { user } = useAuth();
  const careers = useQuery({ queryKey: ['careers'], queryFn: () => Api.careers(true) });
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const compare = useQuery({ queryKey: ['compare'], queryFn: Api.compare, enabled: user?.role === 'student' });
  const coverage = new Map((compare.data ?? []).map((c) => [c.occupation_uri, c]));
  const target = profile.data?.target_occupation_uri;
  const code = profile.data?.riasec_code;

  const rows = [...(careers.data ?? [])].sort((a, b) => {
    if (a.uri === target) return -1;
    if (b.uri === target) return 1;
    return (coverage.get(b.uri)?.essential_coverage ?? 0) - (coverage.get(a.uri)?.essential_coverage ?? 0);
  });

  return (
    <Screen refreshing={careers.isRefetching || compare.isRefetching} onRefresh={() => { careers.refetch(); compare.refetch(); }}>
      <P muted small>
        Target IT careers, mapped to ESCO occupations. Coverage = essential skills you have confirmed.
        {code ? ` “Interest match” uses your interest code ${code}.` : ''}
      </P>
      {careers.isLoading && <Loading />}
      {careers.error && <ErrorBox error={careers.error} onRetry={() => careers.refetch()} retrying={careers.isRefetching} />}
      {rows.map((c) => {
        const cov = coverage.get(c.uri);
        const fit = interestFit(code, c.display_name);
        const isTarget = c.uri === target;
        return (
          <Card key={c.uri} onPress={() => router.push({ pathname: '/career', params: { uri: c.uri } })} style={isTarget ? { borderColor: colors.gold, borderWidth: 2 } : undefined}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{c.display_name}</Text>
                <Text style={{ fontSize: 12, color: colors.muted }}>ESCO: {c.label}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Row>
            <Row style={{ flexWrap: 'wrap' }}>
              {isTarget && <Badge tone="goal" label="Your goal" />}
              {fit !== null && fit >= 0.5 && <Badge tone="gold" label="Interest match" />}
              {cov && <Badge tone="optional" label={`${cov.missing_essential} essential skills to learn`} />}
            </Row>
            {cov && (
              <>
                <Progress value={cov.essential_coverage} color={isTarget ? colors.primary : colors.have} />
                <P small muted>{pct(cov.essential_coverage)} covered</P>
              </>
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
