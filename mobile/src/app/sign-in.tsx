import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getServer } from '@/api/client';
import * as Api from '@/api/endpoints';
import { Button, Card, ErrorBox, Field, P } from '@/ui/components';
import { colors } from '@/ui/theme';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const health = useQuery({ queryKey: ['health', getServer()], queryFn: Api.health, retry: 0 });
  const send = useMutation({
    mutationFn: () => Api.requestOtp(email.trim().toLowerCase()),
    onSuccess: () => router.push({ pathname: '/verify', params: { email: email.trim().toLowerCase() } }),
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.primary }}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1, justifyContent: 'center', padding: 20, gap: 20 }}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <View style={{ width: 72, height: 72, borderRadius: 20, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="git-network-outline" size={40} color={colors.primaryDark} />
          </View>
          <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>SkillPath LK</Text>
          <Text style={{ color: '#F3D9DC', textAlign: 'center' }}>Career guidance & skill development{'\n'}University of Sri Jayewardenepura</Text>
        </View>

        <Card>
          <Field
            label="University e-mail"
            placeholder="you@sjp.ac.lk"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
            onSubmitEditing={() => email.includes('@') && send.mutate()}
            hint="We e-mail you a 6-digit sign-in code. Only sjp.ac.lk addresses can sign in."
          />
          {send.error && <ErrorBox error={send.error} />}
          <Button title="Send code" icon="mail-outline" onPress={() => send.mutate()} loading={send.isPending} disabled={!email.includes('@')} />
          <P muted small>Demo accounts: demo.nimal@sjp.ac.lk (student) · demo.cgu@sjp.ac.lk · demo.itadmin@sjp.ac.lk. The code appears in Mailpit on the PC (localhost:8025).</P>
        </Card>

        <Pressable onPress={() => router.push('/server')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Ionicons
            name={health.isSuccess ? 'checkmark-circle' : health.isError ? 'close-circle' : 'ellipse-outline'}
            size={16}
            color={health.isSuccess ? '#9BE3B5' : health.isError ? '#FFB4AB' : '#F3D9DC'}
          />
          <Text style={{ color: '#F3D9DC' }}>
            Server: {getServer()} {health.isError ? '(not reachable — tap to change)' : '· change'}
          </Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
