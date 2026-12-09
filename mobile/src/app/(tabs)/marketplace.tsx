import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Skill } from '@/api/types';
import { lkr, MODE_LABEL, STATUS_LABEL } from '@/lib/format';
import { rememberListings } from '@/lib/selection';
import { Avatar, Badge, Button, Card, Chip, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen, Segmented, Tone } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';
import { colors } from '@/ui/theme';

const DISTANCES = [undefined, 5, 10, 25, 50] as const;
const STATUS_TONE: Record<string, Tone> = { requested: 'progress', accepted: 'have', completed: 'have', declined: 'missing', cancelled: 'optional' };

export default function Marketplace() {
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });
  const [tab, setTab] = useState<'browse' | 'mine'>('browse');
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'browse', label: 'Find a peer tutor' }, { value: 'mine', label: 'My sessions' }]} />
      {tab === 'browse' ? <Browse allowPaid={config.data?.allow_paid_sessions ?? false} /> : <Mine />}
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
  const filters = { skill_uri: skill?.uri, max_price_lkr: maxPrice ? Number(maxPrice) : undefined, within_km: km };
  const q = useQuery({
    queryKey: ['listings', filters],
    queryFn: async () => {
      const rows = await Api.searchListings(filters);
      rememberListings(rows);
      return rows;
    },
  });
  const locationReady = location.data?.status === 'ok';
  useEffect(() => {
    if (location.data && !locationReady) setKm(undefined);
  }, [location.data, locationReady]);

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Learn from other SJP students</H2>
          <Button small title={showFilters ? 'Hide filters' : 'Filters'} icon="options-outline" variant="ghost" onPress={() => setShowFilters(!showFilters)} />
        </Row>
        <P muted small>Only verified sjp.ac.lk students can offer or book sessions. Locations are approximate (postal area only).{allowPaid ? '' : ' All sessions are free while SkillPath is being tested.'}</P>
        {skill && <Chip label={`Skill: ${skill.label}  âœ•`} selected onPress={() => setSkill(null)} />}
        {showFilters && (
          <View style={{ gap: 10 }}>
            {!skill && <SkillPicker label="Skill" onPick={setSkill} />}
            {allowPaid && <Field label="Maximum price (LKR per session)" keyboardType="numeric" value={maxPrice} onChangeText={(t) => setMaxPrice(t.replace(/[^\d.]/g, ''))} placeholder="Any" />}
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>DISTANCE (IN-PERSON)</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              {DISTANCES.map((d) => <Chip key={String(d)} label={d ? `â‰¤ ${d} km` : 'Any'} selected={km === d} onPress={locationReady ? () => setKm(d) : undefined} />)}
            </Row>
            {location.data?.status === 'ok' ? (
              <P small muted>Distances from {location.data.area_label}, using approximate postal areas, never your live location. Online sessions always show.</P>
            ) : location.data && (
              <View style={{ borderRadius: 12, backgroundColor: colors.goldSoft, padding: 10, gap: 6 }}>
                <P small style={{ color: colors.gold }}>{location.data.status === 'missing'
                  ? 'Add your postal code in Profile to filter by distance.'
                  : "We don't recognise your postal code, so distance filters are off. Fix it in Profile."}</P>
                <Button small title="Open Profile" icon="person-outline" variant="ghost" onPress={() => router.push('/(tabs)/profile')} style={{ alignSelf: 'flex-start' }} />
              </View>
            )}
          </View>
        )}
        <Button title="Offer a session" icon="add-circle-outline" variant="secondary" onPress={() => router.push({ pathname: '/listing/new', params: { allowPaid: String(allowPaid) } })} />
      </Card>

      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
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
            <Badge tone="gold" label={l.skill_label} />
            <Badge label={MODE_LABEL[l.mode]} />
            {l.distance_km !== null && <Badge tone="have" label={`${l.distance_km} km`} />}
          </Row>
          <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Avatar name={l.tutor.name} colour={l.tutor.avatar_colour} size={28} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{l.tutor.name}</Text>
            {l.tutor.department && <Text style={{ fontSize: 13, color: colors.muted }}>Â· {l.tutor.department}</Text>}
            <Text style={{ fontSize: 13, color: colors.muted }}>Â· {l.tutor.sessions_completed > 0 ? `${l.tutor.sessions_completed} sessions taught` : 'New tutor'}</Text>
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

function Mine() {
  const q = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests, refetchInterval: 20_000 });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <Empty icon="chatbubbles-outline" title="No sessions yet" body="Requests you send, and requests for sessions you offer, appear here." />;
  return (
    <View style={{ gap: 10 }}>
      {q.data.map((r) => (
        <Card
          key={r.id}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: String(r.id), title: r.listing_title, role: r.role, status: r.status } })}
        >
          <Row style={{ alignItems: 'center' }}>
            <Avatar name={r.other_name} colour={r.other_avatar_colour} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{r.listing_title}</Text>
              <P small muted>{r.role === 'tutor' ? 'You are teaching' : 'You are learning'} Â· with {r.other_name}</P>
            </View>
            <Badge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status] ?? r.status} />
          </Row>
          {r.note && <P small muted>â€œ{r.note}â€</P>}
        </Card>
      ))}
    </View>
  );
}


