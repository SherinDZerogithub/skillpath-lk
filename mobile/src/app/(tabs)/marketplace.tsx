import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import * as Api from '@/api/endpoints';
import type { Skill } from '@/api/types';
import { lkr, MODE_LABEL, STATUS_LABEL } from '@/lib/format';
import { rememberListings } from '@/lib/selection';
import { Badge, Button, Card, Chip, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen, Segmented, Tone } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';
import { colors } from '@/ui/theme';

const DISTANCES = [undefined, 5, 10, 25, 50] as const;
const STATUS_TONE: Record<string, Tone> = { requested: 'progress', accepted: 'have', completed: 'have', declined: 'missing', cancelled: 'optional' };

export default function Marketplace() {
  const [tab, setTab] = useState<'browse' | 'mine'>('browse');
  return (
    <Screen>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'browse', label: 'Find a peer tutor' }, { value: 'mine', label: 'My sessions' }]} />
      {tab === 'browse' ? <Browse /> : <Mine />}
    </Screen>
  );
}

function Browse() {
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const [skill, setSkill] = useState<Skill | null>(null);
  const [maxPrice, setMaxPrice] = useState('');
  const [km, setKm] = useState<number | undefined>(undefined);
  const [showFilters, setShowFilters] = useState(false);
  const filters = { skill_uri: skill?.uri, max_price_lkr: maxPrice ? Number(maxPrice) : undefined, within_km: km };
  const q = useQuery({
    queryKey: ['listings', filters],
    queryFn: async () => {
      const rows = await Api.searchListings(filters);
      rememberListings(rows);
      return rows;
    },
  });
  const hasArea = !!profile.data?.postal_code;

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Learn from other SJP students</H2>
          <Button small title={showFilters ? 'Hide filters' : 'Filters'} icon="options-outline" variant="ghost" onPress={() => setShowFilters(!showFilters)} />
        </Row>
        <P muted small>Only verified sjp.ac.lk students can offer or book sessions. Locations are approximate (postal area only).</P>
        {skill && <Chip label={`Skill: ${skill.label}  ✕`} selected onPress={() => setSkill(null)} />}
        {showFilters && (
          <View style={{ gap: 10 }}>
            {!skill && <SkillPicker label="Skill" onPick={setSkill} />}
            <Field label="Maximum price (LKR per session)" keyboardType="numeric" value={maxPrice} onChangeText={(t) => setMaxPrice(t.replace(/[^\d.]/g, ''))} placeholder="Any" />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>DISTANCE (IN-PERSON)</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              {DISTANCES.map((d) => <Chip key={String(d)} label={d ? `≤ ${d} km` : 'Any'} selected={km === d} onPress={() => setKm(d)} />)}
            </Row>
            {!hasArea && <P small style={{ color: colors.progress }}>Set your postal code in Profile to filter and sort by distance.</P>}
          </View>
        )}
        <Button title="Offer a session" icon="add-circle-outline" variant="secondary" onPress={() => router.push('/listing/new')} />
      </Card>

      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <Empty icon="people-outline" title="No sessions match" body="Try removing a filter, or offer a session yourself." />}
      {q.data?.map((l) => (
        <Card key={l.id} onPress={() => router.push({ pathname: '/listing/[id]', params: { id: String(l.id) } })}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.text }}>{l.title}</Text>
            <Text style={{ fontWeight: '800', color: colors.primary }}>{l.price_lkr ? lkr(l.price_lkr) : 'Free'}</Text>
          </Row>
          <Row style={{ flexWrap: 'wrap' }}>
            <Badge tone="gold" label={l.skill_label} />
            <Badge label={MODE_LABEL[l.mode]} />
            {l.distance_km !== null && <Badge tone="have" label={`${l.distance_km} km`} />}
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
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.text }}>{r.listing_title}</Text>
            <Badge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status] ?? r.status} />
          </Row>
          <P small muted>{r.role === 'tutor' ? 'You are the tutor' : 'You are learning'}{r.note ? ` · “${r.note}”` : ''}</P>
        </Card>
      ))}
    </View>
  );
}
