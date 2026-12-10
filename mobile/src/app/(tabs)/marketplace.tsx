import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Skill } from '@/api/types';
import { useConfig } from '@/lib/config';
import { cleanPriceInput, lkr, MODE_LABEL, parsePrice, sessionTime, STATUS_LABEL } from '@/lib/format';
import { DISTANCES, distanceLabel } from '@/lib/marketplace';
import { isUnread, useSeenMessages } from '@/lib/seenMessages';
import { rememberListings } from '@/lib/selection';
import { Avatar, Badge, Button, Card, Chip, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen, Segmented, Tone } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';
import { colors } from '@/ui/theme';

const STATUS_TONE: Record<string, Tone> = { requested: 'progress', accepted: 'progress', completed: 'gold', declined: 'optional', cancelled: 'optional' };

export default function Marketplace() {
  const { allowPaid } = useConfig();
  const [tab, setTab] = useState<'browse' | 'mine'>('browse');
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'browse', label: 'Find a peer tutor' }, { value: 'mine', label: 'My sessions' }]} />
      {tab === 'browse' ? <Browse allowPaid={allowPaid} /> : <Mine />}
    </Screen>
  );
}

function Browse({ allowPaid }: { allowPaid: boolean }) {
  const location = useQuery({ queryKey: ['marketplace-location'], queryFn: Api.marketplaceLocation });
  const [skill, setSkill] = useState<Skill | null>(null);
  const [maxPrice, setMaxPrice] = useState('');
  const [km, setKm] = useState<number | undefined>(undefined);
  const [showFilters, setShowFilters] = useState(false);
  const [paymentInfo, setPaymentInfo] = useState<number | null>(null);
  const parsedMaxPrice = parsePrice(maxPrice);
  const filters = { skill_uri: skill?.uri, ...(allowPaid && parsedMaxPrice !== null ? { max_price_lkr: parsedMaxPrice } : {}), within_km: km };
  const q = useQuery({
    queryKey: ['listings', filters],
    queryFn: async () => {
      const rows = await Api.searchListings(filters);
      rememberListings(rows);
      return rows;
    },
  });
  // Same rule as web: without a usable postal code the backend ignores within_km, so the chips are off and
  // any earlier choice goes back to Anywhere rather than looking applied.
  const distanceOff = !!location.data && location.data.status !== 'ok';
  useEffect(() => {
    if (distanceOff) setKm(undefined);
  }, [distanceOff]);

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Learn from other SJP students</H2>
          <Button small title={showFilters ? 'Hide filters' : 'Filters'} icon="options-outline" variant="ghost" onPress={() => setShowFilters(!showFilters)} />
        </Row>
        <P muted small>Only verified sjp.ac.lk students can offer or book sessions. Locations are approximate (postal area only).{allowPaid ? '' : ' All sessions are free while SkillPath is being tested.'}</P>
        {skill && <Chip label={`Skill: ${skill.label}  ✕`} selected onPress={() => setSkill(null)} />}
        {showFilters && (
          <View style={{ gap: 10 }}>
            {!skill && <SkillPicker label="Skill" onPick={setSkill} />}
            {allowPaid && <>
              <Field label="Maximum price (LKR per session)" keyboardType="number-pad" value={maxPrice} onChangeText={(t) => setMaxPrice(cleanPriceInput(t))} placeholder="Any" />
            </>}
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>DISTANCE (IN-PERSON)</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              {DISTANCES.map((d) => <Chip key={String(d)} label={distanceLabel(d)} selected={km === d} disabled={distanceOff} onPress={() => setKm(d)} />)}
            </Row>
            {location.data?.status === 'ok' ? (
              <P small muted>Distances from {location.data.area_label}, using approximate postal areas, never your live location. Online sessions always show.</P>
            ) : location.data && (
              <View style={{ borderRadius: 12, backgroundColor: colors.goldSoft, padding: 10, gap: 6 }}>
                <P small style={{ color: colors.progress }}>{location.data.status === 'missing'
                  ? 'Add your postal code in Profile to filter by distance.'
                  : "We don't recognise your postal code, so distance filters are off. Fix it in Profile."}</P>
                <Button small title="Open Profile" icon="person-outline" variant="ghost" onPress={() => router.push('/(tabs)/profile')} style={{ alignSelf: 'flex-start' }} />
              </View>
            )}
          </View>
        )}
        <Button title="Offer a session" icon="add-circle-outline" variant="secondary" onPress={() => router.push('/listing/new')} />
      </Card>

      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} retrying={q.isRefetching} />}
      {q.data && q.data.length === 0 && <Empty icon="people-outline" title="No sessions match" body="Try removing a filter, or offer a session yourself." />}
      {q.data?.map((l) => (
        <Card key={l.id} onPress={() => router.push({ pathname: '/listing/[id]', params: { id: String(l.id) } })}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.text }}>{l.title}</Text>
            <Row style={{ alignItems: 'center' }}>
              <Text style={{ fontWeight: '800', color: colors.primary }}>{allowPaid && l.price_lkr ? lkr(l.price_lkr) : 'Free'}</Text>
              {allowPaid && l.price_lkr > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Payment information" onPress={(e) => { e.stopPropagation(); setPaymentInfo(paymentInfo === l.id ? null : l.id); }} hitSlop={8}><Ionicons name="information-circle-outline" size={20} color={colors.muted} /></Pressable>}
            </Row>
          </Row>
          {allowPaid && l.price_lkr > 0 && paymentInfo === l.id && <P small muted>Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.</P>}
          <Row style={{ flexWrap: 'wrap' }}>
            <Badge tone="optional" label={l.skill_label} />
            <Badge label={MODE_LABEL[l.mode]} />
            {l.distance_km !== null && <Badge tone="optional" label={`${l.distance_km} km`} />}
          </Row>
          <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Avatar name={l.tutor.name} colour={l.tutor.avatar_colour} size={28} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{l.tutor.name}</Text>
            {l.tutor.department && <Text style={{ fontSize: 13, color: colors.muted }}>· {l.tutor.department}</Text>}
            <Text style={{ fontSize: 13, color: colors.muted }}>· {l.tutor.sessions_completed > 0 ? `${l.tutor.sessions_completed} sessions taught` : 'New tutor'}</Text>
          </Row>
          <P small muted numberOfLines={2}>{l.description}</P>
          {l.area_label && (
            <Row>
              <Ionicons name="location-outline" size={14} color={colors.muted} />
              <P small muted>{l.area_label}</P>
            </Row>
          )}
        </Card>
      ))}
    </View>
  );
}

function ListingsMine() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-listings'], queryFn: Api.myListings });
  if (!q.data?.length) return null;
  const changeStatus = (id: number, status: 'active' | 'closed') => Alert.alert(
    status === 'closed' ? 'Close listing?' : 'Reopen listing?',
    status === 'closed' ? `Students won't be able to request this session any more. Your ${q.data?.find((item) => item.id === id)?.open_requests ?? 0} open sessions stay open.` : 'Reopen this listing?',
    [{ text: 'Cancel', style: 'cancel' }, { text: status === 'closed' ? 'Close' : 'Reopen', onPress: async () => {
      try {
        await Api.updateListing(id, { status });
        qc.invalidateQueries({ queryKey: ['my-listings'] }); qc.invalidateQueries({ queryKey: ['listings'] });
      } catch (error) {
        Alert.alert('Could not update listing', error instanceof Error ? error.message : 'Please try again.');
      }
    } }],
  );
  return <Card><H2>My listings</H2>{q.data.map((l) => <View key={l.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 10 }}>
    <Text style={{ fontWeight: '700', color: colors.text }}>{l.title}</Text>
    <P small muted>{l.skill_label} · {l.open_requests} requested or accepted · {l.status}</P>
    {l.status === 'hidden' ? <P small style={{ color: colors.missing }}>Hidden by the Career Guidance Unit</P> : <Row>
      <Button small title="Edit" variant="ghost" onPress={() => router.push({ pathname: '/listing/edit' as never, params: { id: String(l.id) } })} />
      <Button small title={l.status === 'active' ? 'Close listing' : 'Reopen listing'} variant="ghost" onPress={() => changeStatus(l.id, l.status === 'active' ? 'closed' : 'active')} />
    </Row>}
  </View>)}</Card>;
}

function Mine() {
  const q = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests, refetchInterval: 20_000 });
  const seen = useSeenMessages();
  // Refresh when the student comes back to this tab (e.g. from a chat), not only on the 20 s poll.
  const { refetch } = q;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} retrying={q.isRefetching} />;
  if (!q.data?.length) return <View style={{ gap: 10 }}><ListingsMine /><Empty icon="chatbubbles-outline" title="No sessions yet" body="Requests you send, and requests for sessions you offer, appear here." /></View>;
  return (
    <View style={{ gap: 10 }}>
      <ListingsMine />
      {q.data.map((r) => {
        const unread = isUnread(r, seen.data);
        return (
        <Card
          key={r.id}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: String(r.id), title: r.listing_title, role: r.role, status: r.status } })}
        >
          <Row style={{ alignItems: 'center' }}>
            <Avatar name={r.other_name} colour={r.other_avatar_colour} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: unread ? '900' : '700', color: colors.text }}>{r.listing_title}</Text>
              <P small muted>{r.role === 'tutor' ? 'You are teaching' : 'You are learning'} · with {r.other_name}</P>
            </View>
            {unread && <View accessible accessibilityLabel="New messages" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
            <Badge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status] ?? r.status} />
          </Row>
          {r.proposed_time && <Row><Ionicons name="calendar-outline" size={14} color={colors.muted} /><P small muted>{sessionTime(r.proposed_time)}</P></Row>}
          {r.note && <P small muted>“{r.note}”</P>}
        </Card>
        );
      })}
    </View>
  );
}


