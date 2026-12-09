import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { lkr, MODE_LABEL } from '@/lib/format';
import { listingById } from '@/lib/selection';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Field, H2, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

/** Accepts "2026-12-20 16:30" (local time) and returns ISO 8601, or null if empty/invalid. */
function parseLocal(s: string): string | null | 'invalid' {
  const t = s.trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!m) return 'invalid';
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return isNaN(d.getTime()) ? 'invalid' : d.toISOString();
}

export default function ListingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });
  const qc = useQueryClient();
  const l = listingById(Number(id));
  const [note, setNote] = useState('');
  const [when, setWhen] = useState('');
  const [reportText, setReportText] = useState('');
  const [reporting, setReporting] = useState(false);

  const when_ = parseLocal(when);
  const request = useMutation({
    mutationFn: () => Api.requestSession(Number(id), note.trim(), when_ && when_ !== 'invalid' ? when_ : undefined),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['requests'] });
      router.replace({ pathname: '/chat/[id]', params: { id: String(r.id), title: l?.title ?? 'Session', role: 'learner', status: 'requested' } });
    },
  });
  const report = useMutation({
    mutationFn: () => Api.report(reportText.trim(), { listing_id: Number(id) }),
    onSuccess: () => {
      setReporting(false);
      setReportText('');
      Alert.alert('Reported', 'The Career Guidance Unit will review this listing.');
    },
  });
  const hide = useMutation({
    mutationFn: () => Api.hideListing(Number(id)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['listings'] });
      router.back();
    },
  });

  if (!l) return <Screen><Empty title="Listing not loaded" body="Go back to the list and open it again." /></Screen>;

  return (
    <Screen>
      <Stack.Screen options={{ title: l.skill_label }} />
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{l.title}</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge tone="gold" label={l.skill_label} />
          <Badge label={MODE_LABEL[l.mode]} />
          <Badge tone="have" label={config.data?.allow_paid_sessions && l.price_lkr ? `${lkr(l.price_lkr)} / session` : 'Free'} />
        </Row>
        <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar name={l.tutor.name} colour={l.tutor.avatar_colour} size={32} />
          <P style={{ fontWeight: '700' }}>{l.tutor.name}</P>
          {l.tutor.department && <P small muted>· {l.tutor.department}</P>}
          <P small muted>· {l.tutor.sessions_completed > 0 ? `${l.tutor.sessions_completed} sessions taught` : 'New tutor'}</P>
        </Row>
        {config.data?.allow_paid_sessions && l.price_lkr > 0 && <P small muted>Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.</P>}
        {l.area_label && (
          <Row>
            <Ionicons name="location-outline" size={16} color={colors.muted} />
            <P muted>{l.area_label}{l.distance_km !== null ? ` · about ${l.distance_km} km from you` : ''}</P>
          </Row>
        )}
        <P>{l.description}</P>
      </Card>

      <Card>
        <H2>Request a session</H2>
        <Field label="Message to the tutor (optional)" multiline value={note} onChangeText={setNote} maxLength={1000} placeholder="What do you want to learn? When are you free?" />
        <Field label="Proposed time (optional)" placeholder="2026-12-20 16:30" value={when} onChangeText={setWhen} hint="Format: YYYY-MM-DD HH:MM, your local time" />
        {when_ === 'invalid' && <P small style={{ color: colors.missing }}>Use the format 2026-12-20 16:30</P>}
        {request.error && <ErrorBox error={request.error} />}
        <Button title="Send request" icon="send" onPress={() => request.mutate()} loading={request.isPending} disabled={when_ === 'invalid'} />
      </Card>

      {reporting ? (
        <Card>
          <H2>Report this listing</H2>
          <Field multiline value={reportText} onChangeText={setReportText} placeholder="What is wrong with it? (at least 5 characters)" />
          {report.error && <ErrorBox error={report.error} />}
          <Row>
            <Button title="Send report" variant="danger" onPress={() => report.mutate()} loading={report.isPending} disabled={reportText.trim().length < 5} style={{ flex: 1 }} />
            <Button title="Cancel" variant="ghost" onPress={() => setReporting(false)} />
          </Row>
        </Card>
      ) : (
        <Button title="Report listing" icon="flag-outline" variant="ghost" onPress={() => setReporting(true)} />
      )}
      {user?.role === 'cgu' && (
        <Button title="Hide listing (CGU moderation)" icon="eye-off-outline" variant="danger" onPress={() => hide.mutate()} loading={hide.isPending} />
      )}
      {hide.error && <ErrorBox error={hide.error} />}
    </Screen>
  );
}
