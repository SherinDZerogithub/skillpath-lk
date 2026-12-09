import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import * as Api from '@/api/endpoints';
import type { ListingMode, Skill } from '@/api/types';
import { MODE_LABEL } from '@/lib/format';
import { Button, Card, Chip, ErrorBox, Field, P, Row, Screen } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';
import { colors } from '@/ui/theme';

export default function NewListing() {
  const { allowPaid: allowPaidParam } = useLocalSearchParams<{ allowPaid?: string }>();
  const allowPaid = allowPaidParam === 'true';
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const location = useQuery({ queryKey: ['marketplace-location'], queryFn: Api.marketplaceLocation });
  const mine = (profile.data?.skills ?? []).filter((s) => s.confirmed);
  const uniqueMine = [...new Map(mine.map((s) => [s.skill_uri, s])).values()];

  const [skill, setSkill] = useState<Skill | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('0');
  const [mode, setMode] = useState<ListingMode>('online');

  const create = useMutation({
    mutationFn: () => Api.createListing({ skill_uri: skill!.uri, title: title.trim(), description: description.trim(), price_lkr: allowPaid ? Number(price || 0) : 0, mode }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['listings'] });
      router.back();
    },
  });
  const ok = !!skill && title.trim().length >= 3 && description.trim().length >= 10 && Number(price) <= 100000;

  return (
    <Screen>
      <Card>
        <P style={{ fontWeight: '700' }}>Skill you will teach</P>
        {skill ? (
          <Chip label={`${skill.label}  âœ•`} selected onPress={() => setSkill(null)} />
        ) : (
          <>
            {uniqueMine.length > 0 && (
              <>
                <P muted small>From your confirmed skills:</P>
                <Row style={{ flexWrap: 'wrap' }}>
                  {uniqueMine.slice(0, 12).map((s) => (
                    <Chip key={s.skill_uri} label={s.label} onPress={() => setSkill({ uri: s.skill_uri, label: s.label, skill_type: '' })} />
                  ))}
                </Row>
              </>
            )}
            <SkillPicker label="Or search ESCO skills" onPick={setSkill} />
          </>
        )}
      </Card>
      <Card>
        <Field label="Title" placeholder="e.g. Python basics for first-years" value={title} onChangeText={setTitle} maxLength={200} />
        <Field label="Description" multiline placeholder="What will you cover? Who is it for? How long is a session?" value={description} onChangeText={setDescription} maxLength={4000} />
        {allowPaid && <Field label="Price per session (LKR)" keyboardType="numeric" value={price} onChangeText={(t) => setPrice(t.replace(/[^\d.]/g, ''))} hint="Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes." />}
        <P style={{ fontWeight: '700' }}>How you meet</P>
        <Row style={{ flexWrap: 'wrap' }}>
          {(Object.keys(MODE_LABEL) as ListingMode[]).map((m) => <Chip key={m} label={MODE_LABEL[m]} selected={mode === m} onPress={() => setMode(m)} />)}
        </Row>
        {!allowPaid && <P small muted>Sessions are free while SkillPath is being tested.</P>}
        {mode !== 'online' && location.data?.status !== 'ok' && (
          <P small style={{ color: colors.progress }}>Add your postal code in Profile so nearby students can find this session. Without it, it won't appear in distance searches.</P>
        )}
      </Card>
      {create.error && <ErrorBox error={create.error} />}
      <Button title="Publish" icon="megaphone-outline" onPress={() => create.mutate()} loading={create.isPending} disabled={!ok} />
    </Screen>
  );
}

