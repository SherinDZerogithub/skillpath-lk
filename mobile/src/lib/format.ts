export const pct = (v: number) => `${Math.round(v * 100)}%`;

export function lkr(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `LKR ${Math.round(v).toLocaleString('en-US')}`;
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
