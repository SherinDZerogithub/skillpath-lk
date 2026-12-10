import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Keyboard, KeyboardAvoidingView, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { ChatMessage, RequestStatus } from '@/api/types';
import { sessionTime, STATUS_LABEL } from '@/lib/format';
import { cancelConfirm, cancelLabel, canMove } from '@/lib/marketplace';
import { useMarkSeen } from '@/lib/seenMessages';
import { chatTime, dayLabel, fullTime, parseServerTime, sameDay } from '@/lib/time';
import { Avatar, Badge, Button, ErrorBox, Field, P, Row } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function Chat() {
  const params = useLocalSearchParams<{ id: string; title?: string; role?: string; status?: string }>();
  const requestId = Number(params.id);
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [reportFor, setReportFor] = useState<ChatMessage | null>(null);
  const [reason, setReason] = useState('');
  const list = useRef<FlatList<ChatRow>>(null);
  // Header height already includes the status bar, so it is the exact distance from the
  // top of the screen to the KeyboardAvoidingView (which now wraps everything below it).
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardOpen(true);
      list.current?.scrollToEnd({ animated: true });
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const requests = useQuery({ queryKey: ['requests'], queryFn: Api.myRequests });
  const config = useQuery({ queryKey: ['public-config'], queryFn: Api.publicConfig });
  const req = requests.data?.find((r) => r.id === requestId);
  const role = req?.role ?? params.role;
  const status = (req?.status ?? params.status ?? 'requested') as RequestStatus;
  const closed = status === 'declined' || status === 'cancelled';

  const msgs = useQuery({ queryKey: ['messages', requestId], queryFn: () => Api.messages(requestId), refetchInterval: 5000 });
  // Everything loaded while this chat is open counts as read (first load and every 5 s poll).
  const markSeen = useMarkSeen();
  const latestId = msgs.data?.reduce((max, m) => Math.max(max, m.id), 0) ?? 0;
  useEffect(() => {
    if (latestId > 0) void markSeen(requestId, latestId);
  }, [markSeen, requestId, latestId]);
  const send = useMutation({
    mutationFn: () => Api.sendMessage(requestId, text.trim()),
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['messages', requestId] }).then(() => list.current?.scrollToEnd({ animated: true }));
    },
  });
  const setStatus = useMutation({
    mutationFn: (s: RequestStatus) => Api.setRequestStatus(requestId, s),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requests'] }),
    // 409: the session moved on since this screen loaded. The message shows below the buttons; refetch the request.
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) void qc.invalidateQueries({ queryKey: ['requests'] });
    },
  });
  const report = useMutation({
    mutationFn: () => Api.report(reason.trim(), { message_id: reportFor!.id }),
    onSuccess: () => {
      setReportFor(null);
      setReason('');
      Alert.alert('Reported', 'The Career Guidance Unit will review this message.');
    },
  });

  const rows = buildRows(msgs.data ?? []);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggleExpanded = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const confirmStatus =(s: RequestStatus, label: string) =>
    Alert.alert(`${label}?`, undefined, [{ text: 'No', style: 'cancel' }, { text: label, onPress: () => setStatus.mutate(s) }]);
  // Same as web: cancelling a request is immediate; cancelling an accepted session asks first.
  const cancel = () => {
    if (status !== 'accepted') return setStatus.mutate('cancelled');
    Alert.alert(cancelConfirm(req?.other_name ?? 'The tutor'), undefined, [
      { text: 'No', style: 'cancel' },
      { text: 'Cancel session', style: 'destructive', onPress: () => setStatus.mutate('cancelled') },
    ]);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['left', 'right']}>
      <Stack.Screen options={{ title: req?.listing_title ?? params.title ?? 'Conversation' }} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={headerHeight}>
        <View style={{ padding: 12, gap: 8, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          {req && <Row style={{ alignItems: 'center' }}>
            <Avatar name={req.other_name} colour={req.other_avatar_colour} size={34} />
            <P style={{ fontWeight: '700' }}>with {req.other_name}</P>
          </Row>}
          <Row style={{ justifyContent: 'space-between' }}>
            <P small muted>{role === 'tutor' ? 'You are the tutor' : 'You are the learner'}</P>
            <Badge tone={status === 'completed' ? 'gold' : closed ? 'optional' : 'progress'} label={STATUS_LABEL[status] ?? status} />
          </Row>
          <Row style={{ flexWrap: 'wrap' }}>
            {role === 'tutor' && canMove(status, 'accepted') && (
              <Button small title="Accept" icon="checkmark" onPress={() => setStatus.mutate('accepted')} />
            )}
            {role === 'tutor' && canMove(status, 'declined') && (
              <Button small title="Decline" variant="ghost" onPress={() => confirmStatus('declined', 'Decline')} />
            )}
            {role === 'tutor' && canMove(status, 'completed') && (
              <Button small title="Mark completed" icon="trophy-outline" onPress={() => confirmStatus('completed', 'Mark completed')} />
            )}
            {role === 'learner' && canMove(status, 'cancelled') && (
              <Button small title={cancelLabel(status)} variant="ghost" onPress={cancel} loading={setStatus.isPending && setStatus.variables === 'cancelled'} />
            )}
          </Row>
          {setStatus.error && <ErrorBox error={setStatus.error} />}
          {config.data?.allow_paid_sessions && (req?.price_lkr ?? 0) > 0 && <P small muted>Payment is arranged between students. SkillPath doesn't handle money, refunds or disputes.</P>}
          {req?.note && !keyboardOpen && <P small muted>Request note: “{req.note}”</P>}
          {req?.proposed_time && !keyboardOpen && <P small muted>Proposed time: {sessionTime(req.proposed_time)}</P>}
        </View>

        <FlatList
          ref={list}
          data={rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={{ padding: 12, flexGrow: 1 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<P muted style={{ textAlign: 'center', marginTop: 40 }}>{msgs.isLoading ? 'Loading…' : 'No messages yet. Say hello and agree a time.'}</P>}
          renderItem={({ item, index }) => {
            if (item.type === 'day') {
              return (
                <View accessibilityRole="header" style={{ alignSelf: 'center', marginTop: index === 0 ? 0 : 12, marginBottom: 4, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>{item.label}</Text>
                </View>
              );
            }
            const m = item.message;
            const full = fullTime(item.at);
            const open = expanded.has(m.id);
            const side = m.mine ? 'flex-end' : 'flex-start';
            return (
              <View style={{ marginTop: index === 0 || item.groupedWithPrev ? 2 : 8, alignItems: side }}>
                <Pressable
                  onPress={() => toggleExpanded(m.id)}
                  onLongPress={() => !m.mine && setReportFor(m)}
                  accessibilityLabel={`${m.mine ? 'You' : (req?.other_name ?? 'Them')}: ${m.body}${full ? `, ${full}` : ''}`}
                  accessibilityHint={m.mine ? 'Tap to show the exact time' : 'Tap to show the exact time. Long-press to report'}
                  style={{
                    maxWidth: '80%', padding: 10, borderRadius: 14,
                    backgroundColor: m.mine ? colors.primary : colors.card, borderWidth: m.mine ? 0 : 1, borderColor: colors.border,
                  }}
                >
                  <Text style={{ color: m.mine ? colors.onPrimary : colors.text, fontSize: 15 }}>{m.body}</Text>
                </Pressable>
                {open && full ? (
                  <Text style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>{full}</Text>
                ) : item.time ? (
                  <Text importantForAccessibility="no" accessibilityElementsHidden style={{ color: colors.muted, fontSize: 11, marginTop: 2 }}>{item.time}</Text>
                ) : null}
              </View>
            );
          }}
        />
        {msgs.error && <View style={{ paddingHorizontal: 12 }}><ErrorBox error={msgs.error} /></View>}

        {reportFor ? (
          <View style={{ padding: 12, gap: 8, backgroundColor: colors.card, borderTopWidth: 1, borderColor: colors.border }}>
            <P small>Report: “{reportFor.body.slice(0, 80)}”</P>
            <P small muted>Sent {fullTime(parseServerTime(reportFor.created_at))}</P>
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
              placeholderTextColor={colors.placeholder}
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
              <Ionicons name="send" size={18} color={colors.onPrimary} />
            </Pressable>
          </View>
        )}
        {send.error && <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}><ErrorBox error={send.error} /></View>}
        {!reportFor && !closed && !keyboardOpen && <P small muted style={{ textAlign: 'center', paddingBottom: 6 }}>Long-press a message to report it</P>}
        {/* Gesture-bar inset only while the keyboard is hidden; otherwise it leaves a gap above the keyboard. */}
        <View style={{ height: keyboardOpen ? 0 : insets.bottom }} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ChatRow =
  | { type: 'day'; key: string; label: string }
  | { type: 'message'; key: string; message: ChatMessage; at: Date; groupedWithPrev: boolean; time: string | null };

/**
 * Turn messages into list rows: a day pill before the first message of each calendar day, and
 * web's grouping (same sender, same day, within 5 minutes of the previous message), with the time
 * shown once, under the last message of each group. Keys come from dates and ids, so they stay stable.
 */
function buildRows(messages: ChatMessage[], now = new Date()): ChatRow[] {
  const rows: ChatRow[] = [];
  let prev: { mine: boolean; at: Date } | null = null;
  for (const message of messages) {
    const at = parseServerTime(message.created_at);
    const valid = !isNaN(at.getTime());
    const prevValid = !!prev && !isNaN(prev.at.getTime());
    if (valid && (!prevValid || !sameDay(prev!.at, at))) {
      rows.push({ type: 'day', key: `day-${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`, label: dayLabel(at, now) });
    }
    const groupedWithPrev = valid && prevValid && prev!.mine === message.mine && sameDay(prev!.at, at)
      && Math.abs(at.getTime() - prev!.at.getTime()) <= 5 * 60_000;
    const last = rows[rows.length - 1];
    if (groupedWithPrev && last?.type === 'message') last.time = null; // only the group's last message keeps its time
    rows.push({ type: 'message', key: `m-${message.id}`, message, at, groupedWithPrev, time: valid ? chatTime(at) : null });
    prev = { mine: message.mine, at };
  }
  return rows;
}
