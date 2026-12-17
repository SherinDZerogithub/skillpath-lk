import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import * as Api from '@/api/endpoints';
import type { ListingMode } from '@/api/types';
import { MODE_LABEL } from '@/lib/format';
import { Button, Card, Chip, ErrorBox, Field, P, Row, Screen } from '@/ui/components';

export default function EditListing() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['listing', id], queryFn: () => Api.getListing(Number(id)) });
  const mine = useQuery({ queryKey: ['my-listings'], queryFn: Api.myListings });
  const listing = q.data;
  const ownListing = mine.data?.find((item) => item.id === Number(id));
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });
  const allowPaid = config.data?.allow_paid_sessions ?? false;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('0');
  const [mode, setMode] = useState<ListingMode>('online');
  // Fill the form once per listing. A later refetch must not overwrite what the student is typing.
  const [filledFor, setFilledFor] = useState<number | null>(null);
  if (listing && filledFor !== listing.id) {
    setFilledFor(listing.id);
    setTitle(listing.title); setDescription(listing.description); setPrice(String(listing.price_lkr)); setMode(listing.mode);
  }
  const save = useMutation({ mutationFn: () => Api.updateListing(Number(id), { title: title.trim(), description: description.trim(), ...(allowPaid ? { price_lkr: Number(price) } : {}), mode }), onSuccess: () => {
    qc.invalidateQueries({ queryKey: ['my-listings'] }); qc.invalidateQueries({ queryKey: ['listings'] }); router.back();
  } });
  if (q.isLoading || mine.isLoading || config.isLoading) return <Screen><P>Loading listing…</P></Screen>;
  if (!listing || !ownListing) return <Screen><ErrorBox error={q.error ?? mine.error ?? new Error('Listing not found.')} onRetry={() => { void q.refetch(); void mine.refetch(); }} retrying={q.isRefetching || mine.isRefetching} /></Screen>;
  if (ownListing.status === 'hidden') return <Screen><Stack.Screen options={{ title: 'Edit listing' }} /><Card><P style={{ fontWeight: '700' }}>Hidden by the Career Guidance Unit</P><P muted>This listing is read-only while it is under moderation.</P></Card></Screen>;
  return <Screen>
    <Stack.Screen options={{ title: 'Edit listing' }} />
    <Card><P muted>Skill: {listing.skill_label} (cannot be changed)</P>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={200} />
      <Field label="Description" multiline value={description} onChangeText={setDescription} maxLength={4000} />
      {allowPaid && <Field label="Price (LKR)" keyboardType="numeric" value={price} onChangeText={(v) => setPrice(v.replace(/[^\d.]/g, ''))} />}
      {!allowPaid && <P small muted>Sessions are free while SkillPath is being tested.</P>}
      <P style={{ fontWeight: '700' }}>How you meet</P><Row style={{ flexWrap: 'wrap' }}>{(Object.keys(MODE_LABEL) as ListingMode[]).map((m) => <Chip key={m} label={MODE_LABEL[m]} selected={mode === m} onPress={() => setMode(m)} />)}</Row>
    </Card>
    {save.error && <ErrorBox error={save.error} />}
    <Button title="Save changes" onPress={() => save.mutate()} loading={save.isPending} disabled={!title.trim() || !description.trim() || (allowPaid && Number(price) > 100000)} />
  </Screen>;
}
