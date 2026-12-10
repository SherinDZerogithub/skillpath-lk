import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, getServer } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import * as Api from '@/api/endpoints';
import { Button, Card, ErrorBox, Field } from '@/ui/components';
import { colors } from '@/ui/theme';

/** Keep in step with `allowed_email_domains` in backend/app/config.py. Subdomains count too (foc.sjp.ac.lk). */
const ALLOWED_EMAIL_DOMAINS = ['sjp.ac.lk'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The last address tried, so it is still there after Back / "Use a different e-mail" from /verify. */
let lastEmail = '';

const normalise = (email: string) => email.trim().toLowerCase();

/** Why this address can't be sent, or null when it can. Only checks the shape and domain; the server stays the authority. */
function emailProblem(email: string): string | null {
  const value = normalise(email);
  if (!EMAIL_SHAPE.test(value)) return 'Enter a full e-mail address.';
  const domain = value.slice(value.lastIndexOf('@') + 1);
  if (!ALLOWED_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) {
    return `Use your university e-mail (ending in ${ALLOWED_EMAIL_DOMAINS.join(' or ')}).`;
  }
  return null;
}

const isNetworkError = (e: unknown) => e instanceof ApiError && e.status === 0;

export default function SignIn() {
  const { sessionExpired, notice } = useAuth();
  const [email, setEmail] = useState(lastEmail);
  // Don't nag mid-typing: show the problem once they leave the field or press send. A kept address counts as typed.
  const [checked, setChecked] = useState(!!lastEmail);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const health = useQuery({ queryKey: ['health', getServer()], queryFn: Api.health, retry: 0 });
  const problem = emailProblem(email);
  const send = useMutation({
    mutationFn: (address: string) => Api.requestOtp(address),
    onSuccess: (_, address) => router.push({ pathname: '/verify', params: { email: address } }),
  });

  // When the keyboard opens, scroll so the field and Send code sit above it.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => scroll.current?.scrollToEnd({ animated: true }));
    return () => sub.remove();
  }, []);

  const submit = () => {
    setChecked(true);
    if (problem || send.isPending) return;
    const address = normalise(email);
    lastEmail = address;
    send.mutate(address);
  };

  const networkError = send.error && isNetworkError(send.error) ? send.error : null;
  const serverError = send.error && !networkError ? (send.error instanceof Error ? send.error.message : String(send.error)) : null;
  const fieldError = serverError ?? (checked ? problem ?? undefined : undefined);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.primary }}>
      {/* Android is edge-to-edge, so the window doesn't resize for the keyboard: "padding" handles it on both platforms. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20, gap: 20 }}
        >
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View style={{ width: 72, height: 72, borderRadius: 20, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="git-network-outline" size={40} color={colors.primaryDark} />
            </View>
            <Text style={{ color: colors.onPrimary, fontSize: 28, fontWeight: '800', textAlign: 'center' }}>SkillPath LK</Text>
            <Text style={{ color: colors.onPrimaryMuted, textAlign: 'center' }}>Career guidance & skill development{'\n'}University of Sri Jayewardenepura</Text>
          </View>

          <Card>
            {sessionExpired && <Text accessibilityLiveRegion="polite" style={{ color: colors.primary, backgroundColor: colors.primarySoft, padding: 12, borderRadius: 10 }}>Your session has expired. Sign in again to continue.</Text>}
            {notice && <Text accessibilityLiveRegion="polite" style={{ color: colors.text, backgroundColor: colors.primarySoft, padding: 12, borderRadius: 10 }}>{notice}</Text>}
            <Field
              label="University e-mail"
              placeholder="you@foc.sjp.ac.lk"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="send"
              autoFocus
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (send.error) send.reset();
              }}
              onBlur={() => email.trim() && setChecked(true)}
              onSubmitEditing={submit}
              error={fieldError}
              hint="Use your university e-mail (anything ending in sjp.ac.lk, e.g. @foc.sjp.ac.lk or @sjp.ac.lk). We'll e-mail you a 6-digit code."
            />
            {networkError && <ErrorBox error={networkError} onRetry={submit} retrying={send.isPending} />}
            <Button title="Send code" icon="mail-outline" onPress={submit} loading={send.isPending} disabled={!!problem} />
          </Card>

          <Pressable onPress={() => router.push('/server')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Ionicons
              name={health.isSuccess ? 'checkmark-circle' : health.isError ? 'close-circle' : 'ellipse-outline'}
              size={16}
              color={health.isSuccess ? colors.ok : health.isError ? colors.bad : colors.onPrimaryMuted}
            />
            <Text style={{ color: colors.onPrimaryMuted, flexShrink: 1, textAlign: 'center' }}>
              Server: {getServer()} {health.isError ? '(not reachable — tap to change)' : '· change'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
