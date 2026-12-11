/**
 * Small fetch wrapper around the FastAPI backend.
 *
 * The server address is configurable in the app (Sign-in screen → "Server"), because it differs between
 * the Android emulator (10.0.2.2 = the PC running Docker) and a real phone on the same Wi-Fi (the PC's LAN IP).
 */
import * as SecureStore from 'expo-secure-store';

import { isProduction } from '@/lib/appVariant';

import type { Health } from './types';

const SERVER_KEY = 'skillpath.server';
const TOKEN_KEY = 'skillpath.token';

/**
 * Android emulator alias for the host PC. Override with EXPO_PUBLIC_API_URL in a .env file.
 * Production builds fail in app.config.ts unless EXPO_PUBLIC_API_URL is an https:// address.
 */
export const DEFAULT_SERVER = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:18000';

export const HTTPS_ONLY_MESSAGE = 'Only secure (https://) servers can be used in this version of the app.';

/** In production only https:// addresses may be used; development and preview builds also allow http://. */
export function isAllowedServer(url: string): boolean {
  return isProduction ? /^https:\/\//i.test(url) : /^https?:\/\//i.test(url);
}

let server = DEFAULT_SERVER;
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;
let unauthorizedNotified = false;

export class ApiError extends Error {
  /** body is the parsed JSON error response, when there was one (e.g. 409 {detail, request_id}). */
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

export function normaliseServer(url: string): string {
  let u = url.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  // A bare host gets a scheme: http:// for local testing, https:// in production (http:// is refused there).
  if (u && !/^https?:\/\//i.test(u)) u = `${isProduction ? 'https' : 'http'}://${u}`;
  return u;
}

export async function loadSession(): Promise<{ server: string; token: string | null }> {
  const stored = await SecureStore.getItemAsync(SERVER_KEY);
  // An http:// address left over from a test install is ignored in a production build.
  server = stored && isAllowedServer(stored) ? stored : DEFAULT_SERVER;
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return { server, token };
}

export function getServer() {
  return server;
}

/** Throws ApiError (status 0) for an http:// address in a production build; nothing is saved then. */
export async function setServer(url: string) {
  const next = normaliseServer(url) || DEFAULT_SERVER;
  if (!isAllowedServer(next)) throw new ApiError(0, HTTPS_ONLY_MESSAGE);
  server = next;
  await SecureStore.setItemAsync(SERVER_KEY, server);
}

export async function setToken(t: string | null) {
  token = t;
  if (t) unauthorizedNotified = false;
  if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

type Query = Record<string, string | number | boolean | null | undefined>;

function buildUrl(path: string, query?: Query) {
  const qs = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `${server}/api${path}${qs ? `?${qs}` : ''}`;
}

/** FastAPI errors are {"detail": "text"} or {"detail": [{msg, loc}, ...]} for validation errors. */
function errorMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { msg?: string; loc?: (string | number)[] };
    const field = first.loc?.filter((p) => p !== 'body' && p !== 'query').join('.');
    return field ? `${field}: ${first.msg}` : first.msg ?? 'Invalid input';
  }
  if (status === 0) return 'No connection';
  return `Server error (${status})`;
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  opts: { query?: Query; body?: unknown; form?: FormData; timeoutMs?: number } = {},
): Promise<T> {
  // Defence in depth: never send the token or any data to an http:// server in a production build.
  if (!isAllowedServer(server)) throw new ApiError(0, HTTPS_ONLY_MESSAGE);
  const headers: Record<string, string> = { Accept: 'application/json' };
  const sentToken = token;
  if (sentToken) headers.Authorization = `Bearer ${sentToken}`;
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form; // fetch sets the multipart boundary itself
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), { method, headers, body, signal: controller.signal });
  } catch {
    throw unreachable(server);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && sentToken && !unauthorizedNotified) {
      unauthorizedNotified = true;
      onUnauthorized?.();
    }
    throw new ApiError(res.status, errorMessage(data, res.status), data);
  }
  return data as T;
}

function unreachable(address: string) {
  return new ApiError(0, `Cannot reach the server at ${address}. Check that the backend is running and the server address is right.`);
}

const NOT_SKILLPATH = "That address answered, but it isn't a SkillPath server.";

/**
 * Test a candidate server address without using it: no saved address changes, nothing is written to
 * SecureStore and the student's token is never sent (an untested host must not receive it).
 */
export async function checkServer(candidate: string): Promise<Health> {
  const raw = candidate.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)?.[1];
  const address = normaliseServer(raw);
  if ((scheme && !/^https?$/i.test(scheme)) || !/^https?:\/\/[^/\s]+/i.test(address)) {
    throw new ApiError(0, isProduction ? 'Address must start with https://' : 'Address must start with http:// or https://');
  }
  // Refused before any request is made, so nothing goes out over plain HTTP.
  if (!isAllowedServer(address)) throw new ApiError(0, HTTPS_ONLY_MESSAGE);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let res: Response;
  try {
    res = await fetch(`${address}/api/health`, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
  } catch {
    throw unreachable(address);
  } finally {
    clearTimeout(timer);
  }

  let data: unknown = null;
  try {
    data = JSON.parse(await res.text());
  } catch {
    throw new ApiError(res.status, NOT_SKILLPATH);
  }
  if (!res.ok) {
    if (res.status === 404 || res.status === 405) throw new ApiError(res.status, NOT_SKILLPATH);
    throw new ApiError(res.status, errorMessage(data, res.status));
  }
  const h = data as Partial<Health> | null;
  if (!h || typeof h !== 'object' || typeof h.status !== 'string' || typeof h.graph_backend !== 'string') {
    throw new ApiError(res.status, NOT_SKILLPATH);
  }
  return h as Health;
}

/** A file picked with expo-document-picker, in the shape React Native's FormData accepts. */
export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string | null;
}

export function fileForm(file: PickedFile): FormData {
  const form = new FormData();
  // React Native's FormData takes {uri, name, type} objects for files.
  form.append('file', { uri: file.uri, name: file.name, type: file.mimeType ?? 'application/octet-stream' } as unknown as Blob);
  return form;
}
