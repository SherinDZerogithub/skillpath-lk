import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import * as Api from '@/api/endpoints';
import type { ChatMessage, RequestStatus } from '@/api/types';
import { STATUS_LABEL } from '@/lib/format';
import { Avatar, Badge, Button, ErrorBox, Field, P, Row } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function Chat() {
  const params = useLocalSearchParams<{ id: string; title?: string; role?: string; status?: string }>();
  const requestId = Number(params.id);
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [reportFor, setReportFor] = useState<ChatMessage | null>(null);
  const [reason, setReason] = useState('');
  const list = useRef<FlatList<ChatMessage>>(null);

  const requests = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests });
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });
  const req = requests.data?.find((r) => r.id === requestId);
  const role = req?.role ?? params.role;
  const status = (req?.status ?? params.status ?? 'requested') as RequestStatus;
  const closed = status === 'declined' || status === 'cancelled';

  const msgs = useQuery({ queryKey: ['messages', requestId], queryFn: () => Api.messages(requestId), refetchInterval: 5000 });
  const send = useMutation({
    mutationFn: () => Api.sendMessage(requestId, text.trim()),
    onSuccess: () => {
      setText('');
      qc.invalidateQueries({ queryKey: ['messages', requestId] });
    },
  });
  const setStatus = useMutation({
    mutationFn: (s: RequestStatus) => Api.setRequestStatus(requestId, s),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requests'] }),
  });
  const report = useMutation({
    mutationFn: () => Api.report(reason.trim(), { message_id: reportFor!.id }),
    onSuccess: () => {
      setReportFor(null);
      setReason('');
      Alert.alert('Reported', 'The Career Guidance Unit will review this message.');
    },
  });

  const confirmStatus = (s: RequestStatus, label: string) =>
    Alert.alert(`${label}?`, undefined, [{ text: 'No', style: 'cancel' }, { text: label, onPress: () => setStatus.mutate(s) }]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: req?.listing_title ?? params.title ?? 'Conversation' }} />
      <View style={{ padding: 12, gap: 8, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
        {req && <Row style={{ alignItems: 'center' }}>
          <Avatar name={req.other_name} colour={req.other_avatar_colour} size={34} />
          <P style={{ fontWeight: '700' }}>with {req.other_name}</P>
        </Row>}
        <Row style={{ justifyContent: 'space-between' }}>
          <P small muted>{role === 'tutor' ? 'You are the tutor' : 'You are the learner'}</P>
          <Badge tone={status === 'accepted' || status === 'completed' ? 'have' : closed ? 'missing' : 'progress'} label={STATUS_LABEL[status] ?? status} />
        </Row>
        <Row style={{ flexWrap: 'wrap' }}>
          {role === 'tutor' && status === 'requested' && (
            <>
              <Button small title="Accept" icon="checkmark" onPress={() => setStatus.mutate('accepted')} />
              <Button small title="Decline" variant="ghost" onPress={() => confirmStatus('declined', 'Decline')} />
            </>
          )}
          {role === 'tutor' && status === 'accepted' && (
            <Button small title="Mark completed" icon="trophy-outline" onPress={() => confirmStatus('completed', 'Mark completed')} />
          )}
          {role === 'learner' && (status === 'requested' || status === 'accepted') && (
            <Button small title="Cancel request" variant="ghost" onPress={() => confirmStatus('cancelled', 'Cancel request')} />
          )}
        </Row>
        {setStatus.error && <ErrorBox error={setStatus.error} />}
        {config.data?.allow_paid_sessions && (req?.price_lkr ?? 0) > 0 && <P small muted>Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.</P>}
        {req?.note && <P small muted>Request note: “{req.note}”</P>}
      </View>

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={90}>
        <FlatList
          ref={list}
          data={msgs.data ?? []}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ padding: 12, gap: 8, flexGrow: 1 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<P muted style={{ textAlign: 'center', marginTop: 40 }}>{msgs.isLoading ? 'Loading…' : 'No messages yet. Say hello and agree a time.'}</P>}
          renderItem={({ item }) => (
            <Pressable
              onLongPress={() => !item.mine && setReportFor(item)}
              style={{
                alignSelf: item.mine ? 'flex-end' : 'flex-start', maxWidth: '80%', padding: 10, borderRadius: 14,
                backgroundColor: item.mine ? colors.primary : colors.card, borderWidth: item.mine ? 0 : 1, borderColor: colors.border,
              }}
            >
              <Text style={{ color: item.mine ? '#fff' : colors.text, fontSize: 15 }}>{item.body}</Text>
              <Text style={{ color: item.mine ? '#F3D9DC' : colors.muted, fontSize: 11, marginTop: 2 }}>
                {new Date(item.created_at).toLocaleString()}
              </Text>
            </Pressable>
          )}
        />
        {msgs.error && <View style={{ paddingHorizontal: 12 }}><ErrorBox error={msgs.error} /></View>}

        {reportFor ? (
          <View style={{ padding: 12, gap: 8, backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.border }}>
            <P small>Report: “{reportFor.body.slice(0, 80)}”</P>
            <Field value={reason} onChangeText={setReason} placeholder="Why are you reporting it?" />
            {report.error && <ErrorBox error={report.error} />}
            <Row>
              <Button small title="Send report" variant="danger" onPress={() => report.mutate()} disabled={reason.trim().length < 5} loading={report.isPending} />
              <Button small title="Cancel" variant="ghost" onPress={() => setReportFor(null)} />
            </Row>
          </View>
        ) : closed ? (
          <P muted style={{ textAlign: 'center', padding: 12 }}>This request is closed.</P>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8, padding: 10, backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.border, alignItems: 'flex-end' }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Message"
              placeholderTextColor="#A39A92"
              multiline
              maxLength={2000}
              style={{ flex: 1, maxHeight: 120, backgroundColor: colors.bg, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: colors.text }}
            />
            <Pressable
              onPress={() => text.trim() && send.mutate()}
              disabled={!text.trim() || send.isPending}
              accessibilityLabel="Send"
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: text.trim() ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="send" size={18} color="#fff" />
            </Pressable>
          </View>
        )}
        {send.error && <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}><ErrorBox error={send.error} /></View>}
        {!reportFor && !closed && <P small muted style={{ textAlign: 'center', paddingBottom: 6 }}>Long-press a message to report it</P>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
