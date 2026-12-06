/**
 * Small fetch wrapper around the FastAPI backend.
 *
 * The server address is configurable in the app (Sign-in screen → "Server"), because it differs between
 * the Android emulator (10.0.2.2 = the PC running Docker) and a real phone on the same Wi-Fi (the PC's LAN IP).
 */
import * as SecureStore from 'expo-secure-store';

const SERVER_KEY = 'skillpath.server';
const TOKEN_KEY = 'skillpath.token';

/** Android emulator alias for the host PC. Override with EXPO_PUBLIC_API_URL in a .env file. */
export const DEFAULT_SERVER = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8000';

let server = DEFAULT_SERVER;
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function normaliseServer(url: string): string {
  let u = url.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  return u;
}

export async function loadSession(): Promise<{ server: string; token: string | null }> {
  server = (await SecureStore.getItemAsync(SERVER_KEY)) ?? DEFAULT_SERVER;
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return { server, token };
}

export function getServer() {
  return server;
}

export async function setServer(url: string) {
  server = normaliseServer(url) || DEFAULT_SERVER;
  await SecureStore.setItemAsync(SERVER_KEY, server);
}

export async function setToken(t: string | null) {
  token = t;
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
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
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
    throw new ApiError(0, `Cannot reach the server at ${server}. Check that the backend is running and the server address is right.`);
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
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(res.status, errorMessage(data, res.status));
  }
  return data as T;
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
