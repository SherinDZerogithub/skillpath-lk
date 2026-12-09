/** USJ-inspired palette: maroon + gold on warm paper. */
export const colors = {
  primary: '#7A1F2B',
  primaryDark: '#5A1520',
  primarySoft: '#F4E4E6',
  gold: '#C9971C',
  goldSoft: '#FBF1D9',
  bg: '#FAF7F2',
  card: '#FFFFFF',
  text: '#1F1A17',
  muted: '#6B625C',
  border: '#E6DED5',
  // colour-coded skill states (same meaning as the web app's graph colours)
  have: '#2E7D4F',
  haveSoft: '#E3F2E8',
  missing: '#B3261E',
  missingSoft: '#FBE3E1',
  progress: '#B26A00',
  progressSoft: '#FFF0D6',
  optional: '#5C6B7A',
  optionalSoft: '#E8EDF2',
  demo: '#8A6D00',
  demoSoft: '#FFF6CC',
};

export const avatarColours = {
  sun: { bg: '#F5B82E', fg: '#1F1A17' },
  brand: { bg: '#0E7C74', fg: '#FFFFFF' },
  hib: { bg: '#E0475F', fg: '#FFFFFF' },
  leaf: { bg: '#2E9E5B', fg: '#FFFFFF' },
  sky: { bg: '#36A091', fg: '#FFFFFF' },
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };
