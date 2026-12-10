/**
 * Read state for peer-session chats: { [requestId]: highest message id seen }.
 *
 * Same model as the web (localStorage "skillpath_seen_msgs"): a request has unread messages when the
 * server's newest_message_id is above the id stored here. Persisted in SecureStore so it survives a
 * restart, and mirrored in the React Query cache so the list, the tab badge and the chat stay in step.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { useCallback } from 'react';

import type { SessionRequestRow } from '@/api/types';

const KEY = 'skillpath.seen_msgs';
const QUERY_KEY = ['seen-msgs'] as const;

type Seen = Record<string, number>;

async function load(): Promise<Seen> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Seen) : {};
  } catch {
    return {}; // unreadable read state: start empty
  }
}

let writing: Promise<void> = Promise.resolve();

async function persist(seen: Seen) {
  // Not trimmed: dropping an entry would make an old conversation look unread again, and a few
  // hundred ids are only a few KB. Writes are queued so an older map never overwrites a newer one.
  writing = writing.then(() => SecureStore.setItemAsync(KEY, JSON.stringify(seen))).catch(() => { /* best effort */ });
  await writing;
}

export function useSeenMessages() {
  return useQuery({ queryKey: QUERY_KEY, queryFn: load, staleTime: Infinity, gcTime: Infinity });
}

export function isUnread(r: Pick<SessionRequestRow, 'id' | 'newest_message_id'>, seen: Seen | undefined) {
  if (!seen) return false; // read state still loading: don't flash dots
  return r.newest_message_id != null && r.newest_message_id > (seen?.[String(r.id)] ?? 0);
}

export function unreadCount(requests: SessionRequestRow[] | undefined, seen: Seen | undefined) {
  if (!requests || !seen) return 0;
  return requests.filter((r) => isUnread(r, seen)).length;
}

async function markSeen(qc: QueryClient, requestId: number, messageId: number) {
  const current: Seen = qc.getQueryData<Seen>(QUERY_KEY) ?? (await load());
  const key = String(requestId);
  if ((current[key] ?? 0) >= messageId) return;
  const next = { ...current, [key]: messageId };
  qc.setQueryData(QUERY_KEY, next);
  await persist(next);
}

/** Returns a function that records messageId as seen for requestId (never moves backwards). */
export function useMarkSeen() {
  const qc = useQueryClient();
  return useCallback((requestId: number, messageId: number) => markSeen(qc, requestId, messageId), [qc]);
}
