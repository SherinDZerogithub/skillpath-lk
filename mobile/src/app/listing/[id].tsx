import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';

import { ApiError } from '@/api/client';
import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { useConfig } from '@/lib/config';
import { lkr, MODE_LABEL, sessionTime } from '@/lib/format';
import { listingById } from '@/lib/selection';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Field, H2, P, Row, Screen } from '@/ui/components';
import { colors } from '@/ui/theme';

/** How far ahead a session may be proposed; the backend enforces the same limit (routers/marketplace.py). */
const HORIZON_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Opens one native Android picker dialog; resolves to the chosen value, or null if it was cancelled. */
function pick(mode: 'date' | 'time', value: Date, limits: { minimumDate?: Date; maximumDate?: Date } = {}): Promise<Date | null> {
  return new Promise((resolve) => {
    DateTimePickerAndroid.open({
      mode,
      value,
      ...limits,
      // is24Hour is left out on purpose: the time dialog then follows the device's 12/24-hour setting.
      onValueChange: (_event, date) => resolve(date ?? null),
      onDismiss: () => resolve(null),
    });
  });
}

/** Why a proposed time can't be sent, or null when it's fine. Mirrors the backend's checks. */
function timeProblem(when: Date | null): string | null {
  if (!when) return null;
  if (when.getTime() <= Date.now()) return 'Pick a time in the future.';
  if (when.getTime() > Date.now() + HORIZON_DAYS * DAY_MS) return 'Pick a time within the next 6 months.';
  return null;
}

/** The backend's 422 message for proposed_time, if that is what it rejected. */
function serverTimeError(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const detail = (err.body as { detail?: unknown } | undefined)?.detail;
  if (!Array.isArray(detail)) return null;
  const hit = detail.find((d: { loc?: unknown[] }) => d.loc?.includes('proposed_time')) as { msg?: string } | undefined;
  return hit?.msg ?? null;
}

/** The id of the learner's existing open request, when the backend refused a duplicate with 409. */
function existingRequestId(err: unknown): number | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const id = (err.body as { request_id?: unknown } | undefined)?.request_id;
  return typeof id === 'number' ? id : null;
}

export default function ListingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { allowPaid } = useConfig();
  const qc = useQueryClient();
  const listingId = Number(id);
  // The row tapped in search (if still in memory) shows at once; initialDataUpdatedAt: 0 marks it stale so it
  // is refetched straight away. After a reload or a deep link there is no row, and the query loads it.
  const listing = useQuery({
    queryKey: ['listing', id],
    queryFn: () => Api.getListing(listingId),
    initialData: () => listingById(listingId),
    initialDataUpdatedAt: 0,
    retry: (count, err) => !isGone(err) && count < 1,
  });
  const l = listing.data;
  const [note, setNote] = useState('');
  const [when, setWhen] = useState<Date | null>(null);
  const [reportText, setReportText] = useState('');
  const [reporting, setReporting] = useState(false);

  const request = useMutation({
    mutationFn: () => Api.requestSession(Number(id), note.trim(), when ? when.toISOString() : undefined),
    onError: (err) => {
      if (isGone(err)) {
        qc.invalidateQueries({ queryKey: ['listings'] });
        qc.invalidateQueries({ queryKey: ['listing', id] });
      }
    },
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
      qc.removeQueries({ queryKey: ['listing', id] });
      router.back();
    },
  });

  const refresh = () => void listing.refetch();

  const changeWhen = (next: Date | null) => {
    setWhen(next);
    if (request.error) request.reset(); // a 422 about the old time no longer applies
  };

  const pickTime = async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = when ?? nextWholeHour();
    const day = await pick('date', start, { minimumDate: today, maximumDate: new Date(today.getTime() + HORIZON_DAYS * DAY_MS) });
    if (!day) return;
    const time = await pick('time', new Date(day.getFullYear(), day.getMonth(), day.getDate(), start.getHours(), start.getMinutes()));
    if (!time) return;
    changeWhen(new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes()));
  };

  if (isGone(listing.error) || isGone(request.error)) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Peer session' }} />
        <Empty
          icon="close-circle-outline"
          title="This session is no longer available"
          body="The tutor may have closed it, or it was removed. Look for another session on the same skill."
          action={<Button title="Back to Peer sessions" icon="arrow-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/marketplace'))} />}
        />
      </Screen>
    );
  }
  if (!l && listing.isPending) {
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Loading listing">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </Screen>
    );
  }
  if (!l) {
    return (
      <Screen refreshing={listing.isRefetching} onRefresh={refresh}>
        <ErrorBox error={listing.error ?? new Error('Listing not found.')} onRetry={refresh} retrying={listing.isFetching} />
      </Screen>
    );
  }

  const timeError = serverTimeError(request.error);
  const existingId = existingRequestId(request.error);

  return (
    <Screen refreshing={listing.isRefetching} onRefresh={refresh}>
      <Stack.Screen options={{ title: l.skill_label }} />
      {listing.error && <ErrorBox error={listing.error} onRetry={refresh} retrying={listing.isFetching} />}
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{l.title}</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          <Badge tone="optional" label={l.skill_label} />
          <Badge label={MODE_LABEL[l.mode]} />
          <Badge tone="optional" label={allowPaid && l.price_lkr > 0 ? `${lkr(l.price_lkr)} / session` : 'Free'} />
        </Row>
        <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar name={l.tutor.name} colour={l.tutor.avatar_colour} size={32} />
          <P style={{ fontWeight: '700' }}>{l.tutor.name}</P>
          {l.tutor.department && <P small muted>· {l.tutor.department}</P>}
          <P small muted>· {l.tutor.sessions_completed > 0 ? `${l.tutor.sessions_completed} sessions taught` : 'New tutor'}</P>
        </Row>
        {l.area_label && (
          <Row>
            <Ionicons name="location-outline" size={16} color={colors.muted} />
            <P muted>{l.area_label}{l.distance_km !== null ? ` · about ${l.distance_km} km from you` : ''}</P>
          </Row>
        )}
        <P>{l.description}</P>
        {allowPaid && l.price_lkr > 0 && <P small muted>Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.</P>}
      </Card>

      <Card>
        <H2>Request a session</H2>
        <Field label="Message to the tutor (optional)" multiline value={note} onChangeText={setNote} maxLength={1000} placeholder="What do you want to learn? When are you free?" />
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>Proposed time (optional)</Text>
          <Row style={{ alignItems: 'center' }}>
            <Button
              title={when ? sessionTime(when) : 'Pick a date and time'}
              icon="calendar-outline"
              variant="secondary"
              onPress={() => void pickTime()}
              accessibilityLabel={`Proposed time, ${when ? sessionTime(when) : 'not set'}`}
              style={{ flex: 1 }}
            />
            {when && <Button small title="Clear" variant="ghost" onPress={() => changeWhen(null)} accessibilityLabel="Clear proposed time" />}
          </Row>
          {(timeProblem(when) ?? timeError) && (
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontSize: 12, color: colors.missing }}>{timeProblem(when) ?? timeError}</Text>
          )}
        </View>
        {existingId !== null ? (
          <View style={{ gap: 8 }}>
            <P>You already asked for this session.</P>
            <Button
              title="Open chat"
              icon="chatbubbles-outline"
              variant="secondary"
              onPress={() => router.replace({ pathname: '/chat/[id]', params: { id: String(existingId), title: l.title, role: 'learner' } })}
            />
          </View>
        ) : request.error && !timeError && <ErrorBox error={request.error} />}
        <Button title="Send request" icon="send" onPress={() => request.mutate()} loading={request.isPending} disabled={timeProblem(when) !== null} />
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

/** The next whole hour from now: a sensible starting point for the pickers. */
function nextWholeHour(): Date {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d;
}

/** The listing was removed, closed or hidden (or never existed): the backend answers 404. */
function isGone(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}
