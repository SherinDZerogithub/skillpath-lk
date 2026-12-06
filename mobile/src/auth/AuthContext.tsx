import { useQueryClient } from '@tanstack/react-query';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { loadSession, setToken, setUnauthorizedHandler } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { Me } from '@/api/types';

interface AuthState {
  ready: boolean;          // finished reading the saved session
  user: Me | null;
  signIn: (email: string, code: string) => Promise<Me>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<Me | null>(null);

  const signOut = useCallback(async () => {
    await setToken(null);
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void signOut();
    });
    (async () => {
      const { token } = await loadSession();
      if (token) {
        try {
          setUser(await Api.me());
        } catch {
          // expired token or server unreachable: show the sign-in screen
          await setToken(null);
        }
      }
      setReady(true);
    })();
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const signIn = useCallback(async (email: string, code: string) => {
    const t = await Api.verifyOtp(email, code);
    await setToken(t.access_token);
    const m = await Api.me();
    setUser(m);
    return m;
  }, []);

  const refreshMe = useCallback(async () => {
    setUser(await Api.me());
  }, []);

  const value = useMemo(() => ({ ready, user, signIn, signOut, refreshMe }), [ready, user, signIn, signOut, refreshMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
