import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import * as Api from '@/api/endpoints';
import { Badge, Card, ErrorBox, P, Row, Screen } from '@/ui/components';
import { SkillPicker } from '@/ui/SkillPicker';

export default function AddSkill() {
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const [added, setAdded] = useState<string[]>([]);
  const add = useMutation({
    mutationFn: (s: { uri: string; label: string }) => Api.addSkill(s.uri).then(() => s),
    onSuccess: (s) => {
      setAdded((a) => [s.label, ...a]);
      qc.invalidateQueries();
    },
  });
  const have = new Set((profile.data?.skills ?? []).map((s) => s.skill_uri));

  return (
    <Screen>
      <Card>
        <P muted small>Skills come from the ESCO v1.2 taxonomy, so every career, roadmap and tutor listing uses the same names.</P>
        <SkillPicker exclude={have} onPick={(s) => add.mutate(s)} />
        {add.error && <ErrorBox error={add.error} />}
      </Card>
      {added.length > 0 && (
        <Card>
          <P small style={{ fontWeight: '700' }}>Added</P>
          <Row style={{ flexWrap: 'wrap' }}>
            {added.map((l) => <Badge key={l} tone="have" label={l} />)}
          </Row>
        </Card>
      )}
    </Screen>
  );
}
