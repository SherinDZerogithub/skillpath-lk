import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import * as Api from '@/api/endpoints';
import { useAuth } from '@/auth/AuthContext';
import { Button, Card, ErrorBox, Field, H2, P, Screen } from '@/ui/components';

export default function Verify() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const { signIn } = useAuth();
  const [code, setCode] = useState('');
  const verify = useMutation({ mutationFn: () => signIn(email, code.trim()) });
  // After sign-in the guard in _layout swaps this screen for the tabs automatically.
  const resend = useMutation({ mutationFn: () => Api.requestOtp(email) });

  return (
    <Screen>
      <Card>
        <H2>Check your inbox</H2>
        <P muted>We sent a 6-digit code to {email}. It expires in 10 minutes.</P>
        <Field
          label="Code"
          placeholder="123456"
          keyboardType="number-pad"
          maxLength={6}
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
          onSubmitEditing={() => code.length === 6 && verify.mutate()}
          autoFocus
          style={{ fontSize: 26, letterSpacing: 8, textAlign: 'center' }}
        />
        {verify.error && <ErrorBox error={verify.error} />}
        <Button title="Sign in" onPress={() => verify.mutate()} loading={verify.isPending} disabled={code.length !== 6} />
        <Button title={resend.isSuccess ? 'New code sent' : 'Send a new code'} variant="ghost" onPress={() => resend.mutate()} loading={resend.isPending} />
        {resend.error && <ErrorBox error={resend.error} />}
      </Card>
    </Screen>
  );
}
