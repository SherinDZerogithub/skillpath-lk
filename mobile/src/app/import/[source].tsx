import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { PickedFile } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { ConfirmItem, ExtractionResult, SkillSource, Suggestion } from '@/api/types';
import { methodLabel } from '@/lib/format';
import { linkHost, openExternal } from '@/lib/openLink';
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, H2, Loading, P, Row, Screen, Segmented } from '@/ui/components';
import { colors } from '@/ui/theme';

type Source = 'github' | 'linkedin' | 'certificate';
const TITLES: Record<Source, string> = { github: 'Import from GitHub', linkedin: 'Import from LinkedIn', certificate: 'Import a certificate' };

async function pick(types: string[]): Promise<PickedFile | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.length) return null;
  const a = r.assets[0];
  return { uri: a.uri, name: a.name, mimeType: a.mimeType };
}

export default function ImportScreen() {
  const { source: raw } = useLocalSearchParams<{ source: string }>();
  const source = (['github', 'linkedin', 'certificate'].includes(raw) ? raw : 'github') as Source;
  const profile = useQuery({ queryKey: ['profile'], queryFn: Api.getProfile });
  const [result, setResult] = useState<ExtractionResult | null>(null);

  return (
    <Screen>
      <Stack.Screen options={{ title: TITLES[source] }} />
      {!result ? (
        <>
          {source === 'github' && <GitHubForm initial={profile.data?.github_username ?? ''} onResult={setResult} />}
          {source === 'linkedin' && <LinkedInForm onResult={setResult} />}
          {source === 'certificate' && <CertificateForm onResult={setResult} />}
          <P muted small>
            Only the matched phrase is stored as evidence, never the whole document. Nothing is added until you confirm it.
          </P>
        </>
      ) : (
        <Review result={result} source={source} haveUris={new Set((profile.data?.skills ?? []).filter((s) => s.confirmed).map((s) => s.skill_uri))} onAgain={() => setResult(null)} />
      )}
    </Screen>
  );
}

function GitHubForm({ initial, onResult }: { initial: string; onResult: (r: ExtractionResult) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(initial);
  const [refresh, setRefresh] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fills the saved username once it loads; never overwrites typing
  useEffect(() => setName((n) => n || initial), [initial]);
  const run = useMutation({
    mutationFn: () => Api.extractGithub(name.trim(), refresh),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['profile'] });
      onResult(r);
    },
  });
  return (
    <Card>
      <H2>Your GitHub account</H2>
      <Field
        label="GitHub username or profile link"
        placeholder="e.g. octocat or demo-nimal"
        value={name}
        onChangeText={setName}
        autoCapitalize="none"
        autoCorrect={false}
        hint="Only public repositories are read. Offline demo profiles work only when supervisor demo mode is enabled."
      />
      <Checkbox checked={refresh} onPress={() => setRefresh(!refresh)} label="Read GitHub again" sub="Skip the 30-minute cache (uses more of GitHub's hourly limit)" />
      {run.isPending && <Loading label="Reading repositories and extracting skills…" />}
      {run.error && <ErrorBox error={run.error} />}
      <Button title="Find skills" icon="search" onPress={() => run.mutate()} loading={run.isPending} disabled={!name.trim()} />
    </Card>
  );
}

function LinkedInForm({ onResult }: { onResult: (r: ExtractionResult) => void }) {
  const [mode, setMode] = useState<'text' | 'file'>('text');
  const [text, setText] = useState('');
  const runText = useMutation({ mutationFn: () => Api.extractLinkedinText(text), onSuccess: onResult });
  const runFile = useMutation({
    mutationFn: async () => {
      const f = await pick(['application/zip', 'application/x-zip-compressed', 'application/pdf']);
      return f ? Api.extractLinkedinFile(f) : null;
    },
    onSuccess: (r) => r && onResult(r),
  });
  const busy = runText.isPending || runFile.isPending;
  return (
    <Card>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'text', label: 'Paste text' }, { value: 'file', label: 'Upload file' }]} />
      {mode === 'text' ? (
        <>
          <Field
            label="Profile text"
            multiline
            placeholder="Paste your About, Experience, Skills and Certifications sections"
            value={text}
            onChangeText={setText}
          />
          <Button title="Find skills" icon="search" onPress={() => runText.mutate()} loading={runText.isPending} disabled={text.trim().length < 20} />
        </>
      ) : (
        <>
          <P muted small>
            Upload either the ZIP from LinkedIn → Settings → Data privacy → Get a copy of your data (choose Profile, Skills,
            Positions, Certifications, Education), or your profile's “Save to PDF” file. Up to 50 MB.
          </P>
          <Button title="Choose ZIP or PDF" icon="cloud-upload-outline" onPress={() => runFile.mutate()} loading={runFile.isPending} />
          <Pressable accessibilityRole="link" accessibilityHint="Opens linkedin.com in your browser" onPress={() => openExternal('https://www.linkedin.com/mypreferences/d/download-my-data')}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>Open LinkedIn's data download page</Text>
          </Pressable>
        </>
      )}
      {busy && <Loading label="Extracting skills…" />}
      {(runText.error || runFile.error) && <ErrorBox error={runText.error ?? runFile.error} />}
    </Card>
  );
}

function CertificateForm({ onResult }: { onResult: (r: ExtractionResult) => void }) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const run = useMutation({ mutationFn: () => Api.extractCertificate(file!), onSuccess: onResult });
  return (
    <Card>
      <H2>Certificate (PDF)</H2>
      <P muted small>Text-based PDFs work best. Scanned images without text may find nothing.</P>
      <Button
        title={file ? file.name : 'Choose a PDF'}
        icon="document-attach-outline"
        variant="secondary"
        onPress={async () => setFile(await pick(['application/pdf']))}
      />
      {run.isPending && <Loading label="Reading the certificate…" />}
      {run.error && <ErrorBox error={run.error} />}
      <Button title="Find skills" icon="search" onPress={() => run.mutate()} loading={run.isPending} disabled={!file} />
    </Card>
  );
}

function Review({ result, source, haveUris, onAgain }: { result: ExtractionResult; source: Source; haveUris: Set<string>; onAgain: () => void }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(result.suggestions.map((s) => [s.key, s.preferred.filter((u) => !haveUris.has(u))])),
  );
  const [open, setOpen] = useState<string | null>(null);

  const items: ConfirmItem[] = useMemo(() => {
    const out: ConfirmItem[] = [];
    const seen = new Set<string>();
    for (const s of result.suggestions) {
      for (const uri of picked[s.key] ?? []) {
        if (seen.has(uri)) continue;
        seen.add(uri);
        out.push({ skill_uri: uri, source: source as SkillSource, evidence_text: s.evidence[0]?.snippet ?? s.text, confidence: s.confidence });
      }
    }
    return out;
  }, [picked, result, source]);

  const save = useMutation({
    mutationFn: () => Api.confirmMany(items),
    onSuccess: () => {
      qc.invalidateQueries();
      router.back();
    },
  });

  const toggle = (s: Suggestion, uri: string) =>
    setPicked((p) => {
      const cur = p[s.key] ?? [];
      return { ...p, [s.key]: cur.includes(uri) ? cur.filter((u) => u !== uri) : [...cur, uri] };
    });

  if (result.suggestions.length === 0) {
    return (
      <Empty
        icon="search-outline"
        title="No skills found"
        body={`Checked ${result.documents.length} document(s). Try another source or add skills manually.`}
        action={<Button title="Try again" variant="ghost" onPress={onAgain} />}
      />
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{result.suggestions.length} possible skills</H2>
          <Badge tone="optional" label={methodLabel(result.method)} />
        </Row>
        <P muted small>
          From {result.documents.length} document(s). Ticked items are the obvious matches; check the rest yourself. Tap a card to see where it was found.
        </P>
      </Card>

      {result.suggestions.map((s) => {
        const sel = picked[s.key] ?? [];
        const allHave = s.options.every((o) => haveUris.has(o.uri));
        return (
          <Card key={s.key} onPress={() => setOpen(open === s.key ? null : s.key)} style={allHave ? { opacity: 0.6 } : undefined}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', fontSize: 15, flex: 1, color: colors.text }}>“{s.texts.join('”, “')}”</Text>
              <Ionicons name={open === s.key ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
            </Row>
            <Row style={{ flexWrap: 'wrap' }}>
              <Badge label={`${s.evidence.length} place${s.evidence.length === 1 ? '' : 's'}`} />
              <Badge label={`confidence ${Math.round(s.confidence * 100)}%`} tone={s.confidence >= 0.8 ? 'have' : 'progress'} />
              {s.options.length > 1 && <Badge tone="progress" label="choose the right meaning" />}
            </Row>
            {s.options.map((o) => (
              <Checkbox
                key={o.uri}
                checked={sel.includes(o.uri) || haveUris.has(o.uri)}
                onPress={() => !haveUris.has(o.uri) && toggle(s, o.uri)}
                label={o.label}
                sub={haveUris.has(o.uri) ? 'Already in your profile' : undefined}
              />
            ))}
            {open === s.key && (
              <View style={{ gap: 6, marginTop: 4 }}>
                {s.evidence.slice(0, 5).map((e) => (
                  <View key={e.ref} style={{ backgroundColor: colors.bg, padding: 10, borderRadius: 8, gap: 2 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.muted }}>{e.ref}</Text>
                    <Text style={{ fontSize: 13, color: colors.text }}>{e.snippet}</Text>
                    {e.url && <SourceLink url={e.url} />}
                  </View>
                ))}
              </View>
            )}
          </Card>
        );
      })}

      {save.error && <ErrorBox error={save.error} />}
      <Button
        title={items.length ? `Add ${items.length} skill${items.length === 1 ? '' : 's'} to my profile` : 'Nothing selected'}
        icon="checkmark-done"
        onPress={() => save.mutate()}
        loading={save.isPending}
        disabled={!items.length}
      />
      <Button title="Start over" variant="ghost" onPress={onAgain} />
    </View>
  );
}

/** "Open source" on imported evidence: host shown, only http(s) is tappable. */
function SourceLink({ url }: { url: string }) {
  const host = linkHost(url);
  if (!host) {
    return (
      <Row style={{ flexWrap: 'wrap' }}>
        <Text selectable style={{ fontSize: 12, color: colors.muted, flexShrink: 1 }}>{url}</Text>
        <Badge tone="missing" label="invalid link" />
      </Row>
    );
  }
  return (
    <Text accessibilityRole="link" accessibilityHint={`Opens ${host} in your browser`}
      style={{ fontSize: 12, color: colors.primary }} onPress={() => openExternal(url)}>
      Open source<Text style={{ color: colors.muted }}> · {host}</Text>
    </Text>
  );
}
