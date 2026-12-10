const TOKEN_KEY = "skillpath_token";
const unauthorizedHandlers = new Set<() => void>();
let unauthorizedNotified = false;

export function onUnauthorized(handler: () => void): () => void {
  unauthorizedHandlers.add(handler);
  return () => unauthorizedHandlers.delete(handler);
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly detail?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
  }
}

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(t: string | null) {
  if (t) unauthorizedNotified = false;
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
}

export async function api<T = any>(path: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body = opts.body;
  if (opts.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(`/api${path}`, { ...opts, headers, body });
  if (res.status === 401 && token) {
    setToken(null);
    if (!unauthorizedNotified) {
      unauthorizedNotified = true;
      unauthorizedHandlers.forEach((handler) => handler());
    }
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new ApiError(typeof detail.detail === "string" ? detail.detail : `Request failed (${res.status})`, res.status, detail);
  }
  return res.json();
}

export const qs = (o: Record<string, string | number | boolean | undefined>) =>
  "?" + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));

export type Skill = { uri: string; label: string; skill_type?: string };
export type Career = { uri: string; label: string; display_name: string; is_target: boolean };
