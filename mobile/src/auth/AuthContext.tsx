import { useQueryClient } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { AppState } from 'react-native';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError, loadSession, setToken, setUnauthorizedHandler } from '@/api/client';
import * as Api from '@/api/endpoints';
import type { Me } from '@/api/types';

interface AuthState {
  ready: boolean;          // finished reading the saved session
  bootError: string | null;
  retry: () => Promise<void>;
  user: Me | null;
  signIn: (email: string, code: string) => Promise<Me>;
  signOut: () => Promise<void>;
  /** Sign out after the account was deleted; the sign-in screen then says so. */
  signOutDeleted: () => Promise<void>;
  notice: string | null;
  refreshMe: () => Promise<void>;
  sessionExpired: boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<Me | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const startupCheck = useRef(false);
  const retrying = useRef(false);

  const signOut = useCallback(async () => {
    await setToken(null);
    setUser(null);
    setBootError(null);
    qc.clear();
  }, [qc]);

  const signOutDeleted = useCallback(async () => {
    setSessionExpired(false);
    setReturnTo(null);
    setNotice('Your account was deleted.');
    await signOut();
  }, [signOut]);

  const checkSavedSession = useCallback(async () => {
    setReady(false);
    setBootError(null);
    startupCheck.current = true;
    try {
      const { token } = await loadSession();
      if (token) {
        try {
          setUser(await Api.me(10_000));
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            await setToken(null);
            setUser(null);
          } else {
            setUser(null);
            setBootError(error instanceof Error ? error.message : String(error));
          }
        }
      } else {
        setUser(null);
      }
    } finally {
      startupCheck.current = false;
      setReady(true);
    }
  }, []);

  const retry = useCallback(async () => {
    if (retrying.current) return;
    retrying.current = true;
    try { await checkSavedSession(); }
    finally { retrying.current = false; }
  }, [checkSavedSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (startupCheck.current) return;
      setReturnTo(pathname);
      setSessionExpired(true);
      void signOut();
    });
    return () => setUnauthorizedHandler(null);
  }, [signOut, pathname]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restores the saved session once at start-up
    void checkSavedSession();
  }, [checkSavedSession]);

  useEffect(() => {
    if (!bootError) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void retry();
    });
    return () => sub.remove();
  }, [bootError, retry]);

  const wasOnServer = useRef(false);
  useEffect(() => {
    if (pathname === '/server') {
      wasOnServer.current = true;
    } else if (wasOnServer.current && bootError) {
      wasOnServer.current = false;
      void retry();
    }
  }, [pathname, bootError, retry]);

  const signIn = useCallback(async (email: string, code: string) => {
    const t = await Api.verifyOtp(email, code);
    await setToken(t.access_token);
    const m = await Api.me();
    setUser(m);
    setSessionExpired(false);
    setNotice(null);
    const destination = returnTo;
    setReturnTo(null);
    if (destination && destination !== '/sign-in' && destination !== '/verify') router.replace(destination as never);
    return m;
  }, [returnTo]);

  const refreshMe = useCallback(async () => {
    setUser(await Api.me());
  }, []);

  const value = useMemo(() => ({ ready, bootError, retry, user, signIn, signOut, signOutDeleted, notice, refreshMe, sessionExpired }), [ready, bootError, retry, user, signIn, signOut, signOutDeleted, notice, refreshMe, sessionExpired]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
