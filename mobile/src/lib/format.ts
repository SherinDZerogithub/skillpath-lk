export const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Keep whole-rupee price input to six digits, without redundant leading zeros. */
export function cleanPriceInput(text: string): string {
  const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digits.slice(0, 6);
}

/** Parse a whole-rupee price, returning null when the field is empty. */
export function parsePrice(text: string): number | null {
  if (text === '') return null;
  const value = Number(text);
  return Number.isInteger(value) ? value : null;
}

export function lkr(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `LKR ${Math.round(v).toLocaleString('en-US')}`;
}

/** A session time in the student's own locale and timezone, e.g. "Sat, 20 Dec · 4:30 PM". */
export function sessionTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

export const MODE_LABEL = { online: 'Online', in_person: 'In person', both: 'Online or in person' } as const;

export const SOURCE_LABEL: Record<string, string> = {
  manual: 'Added by you', github: 'GitHub', linkedin: 'LinkedIn', certificate: 'Certificate',
};

export const STATUS_LABEL: Record<string, string> = {
  requested: 'Requested', accepted: 'Accepted', declined: 'Declined', completed: 'Completed', cancelled: 'Cancelled',
};

/** Human label for an extraction method string from the backend (e.g. "github-language", "distilbert"). */
export function methodLabel(m: string): string {
  if (m.includes('distilbert')) return 'DistilBERT model';
  if (m.includes('dictionary') || m.includes('esco')) return 'ESCO dictionary';
  return m.replace(/-/g, ' ');
}

/** ESCO URIs end in a UUID; show only a short tail when no label is available. */
export const shortUri = (uri: string) => {
  const tail = uri.split('/').pop() ?? uri;
  return tail.length > 12 ? `…${tail.slice(-8)}` : tail;
};
