/**
 * Chat timestamps. Labels are built by hand rather than with toLocaleString(), because Hermes on
 * Android often ignores the device's date settings and falls back to US month/day order.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Read lazily and guarded: an installed build made before expo-localization was added has no
// native module, and the chat should still work there (falling back to Intl's default).
let getCalendars: (() => { uses24hourClock: boolean | null }[]) | null | undefined;
function deviceUses24h(): boolean | null {
  if (getCalendars === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      getCalendars = require('expo-localization').getCalendars;
    } catch {
      getCalendars = null;
    }
  }
  try {
    return getCalendars?.()[0]?.uses24hourClock ?? null;
  } catch {
    return null;
  }
}

/**
 * Parse a timestamp from the API. A string without "Z" or a ±hh:mm offset (SQLite in tests, a naive
 * datetime) is treated as UTC rather than local time. Returns an Invalid Date if it can't be parsed.
 */
export function parseServerTime(s: string | null | undefined): Date {
  if (typeof s !== 'string' || !s.trim()) return new Date(NaN);
  let iso = s.trim().replace(' ', 'T');
  // Python sends microseconds; Hermes only reliably parses milliseconds.
  iso = iso.replace(/(\.\d{3})\d+/, '$1');
  const hasTime = iso.includes('T');
  if (hasTime && !/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? new Date(NaN) : d;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Time only, following the device's 12/24-hour setting: "4:30 PM" or "16:30". */
export function chatTime(d: Date): string {
  if (isNaN(d.getTime())) return '';
  const h24 = deviceUses24h();
  if (h24 === true) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (h24 === false) return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole calendar days from d to now in local time (0 = today, 1 = yesterday). DST-safe. */
function daysAgo(d: Date, now: Date): number {
  return Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / 86_400_000);
}

export const sameDay = (a: Date, b: Date) => daysAgo(a, b) === 0;

/** "Today", "Yesterday", "Monday" (within the last 6 days), "9 Dec", or "9 Dec 2025" for another year. */
export function dayLabel(d: Date, now = new Date()): string {
  if (isNaN(d.getTime())) return '';
  const ago = daysAgo(d, now);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago > 1 && ago <= 6) return WEEKDAYS[d.getDay()];
  const label = `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
  return d.getFullYear() === now.getFullYear() ? label : `${label} ${d.getFullYear()}`;
}

/** "Tuesday, 9 December 2026 at 4:30 PM", for screen readers and long-press. */
export function fullTime(d: Date): string {
  if (isNaN(d.getTime())) return '';
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} at ${chatTime(d)}`;
}
