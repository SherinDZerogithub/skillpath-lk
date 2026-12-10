/**
 * SkillPath LK design tokens: the same palette as the web app (frontend/src/index.css @theme).
 * Web is the source of truth. Colours have fixed meanings on both:
 *   brand (lagoon) = the path, primary actions          → primary*
 *   sun            = progress, achievements, finished
 *                    things, and the goal star            → gold*, progress*, goal tone
 *   hibiscus       = gaps, things still missing, errors   → missing*
 *   leaf           = skills you already have              → have*
 * Key names are kept from the old palette so screens did not need rewriting.
 * Contrast (WCAG): muted on bg 4.80:1, on card 5.22:1; white on primary 5.06:1;
 * missing on missingSoft 6.09:1; have on haveSoft 5.67:1; progress on progressSoft 5.21:1.
 */
export const colors = {
  primary: '#0e7c74', // brand-600
  primaryDark: '#0b635d', // brand-700
  primarySoft: '#eaf6f4', // brand-50
  onPrimary: '#FFFFFF', // text and icons on primary
  onPrimaryMuted: '#eaf6f4', // secondary text on primary (brand-50, 4.57:1)
  gold: '#e09d12', // sun-500: the goal star, achievement accents (not for small text)
  goldSoft: '#fff8e6', // sun-50
  goalSoft: '#fdedc2', // sun-100: background of the "Your goal" badge
  bg: '#f3f6f4', // paper
  card: '#FFFFFF',
  text: '#17233b', // ink
  muted: '#646d7c', // ink at 65% on paper (55% only reaches 3.6:1)
  border: '#dde1e2', // ink at 10% on paper
  placeholder: '#747b89', // ink at 60% on white
  shadow: '#17233b',
  // colour-coded skill states (same meaning as the web app's graph colours)
  have: '#1f6e3f', // leaf-700
  haveSoft: '#eaf7ef', // leaf-50
  missing: '#a82a3f', // hib-700 (700, not 500, so text meets contrast)
  missingSoft: '#fdeef1', // hib-50
  progress: '#8f5f06', // sun-700
  progressSoft: '#fff8e6', // sun-50
  optional: '#5C6B7A',
  optionalSoft: '#E8EDF2',
  // demo moved from yellow to violet: yellow now means progress / achievement (sun)
  demo: '#5b4a9e',
  demoSoft: '#efecfa',
  demoBorder: '#cfc8ef',
  // server-health dot on the primary background (sign-in)
  ok: '#cdeedb', // leaf-100, 4.06:1 on primary
  bad: '#fad5dc', // hib-100, 3.76:1 on primary
};

/**
 * Avatar colours. Must match web ui.tsx AVATAR (the PATCH /profile allow-list: sun|brand|hib|leaf|sky).
 * Hex values come from the web's Tailwind theme: sun-400, brand-600, hib-500, leaf-500, and Tailwind's
 * default sky-500 (oklch(68.5% 0.169 237.323)), which the web doesn't override.
 */
export const avatarColours = {
  sun: { bg: '#F5B82E', fg: '#17233b', name: 'Sun' },
  brand: { bg: '#0E7C74', fg: '#FFFFFF', name: 'Lagoon' },
  hib: { bg: '#E0475F', fg: '#FFFFFF', name: 'Hibiscus' },
  leaf: { bg: '#2E9E5B', fg: '#FFFFFF', name: 'Leaf' },
  sky: { bg: '#00A6F4', fg: '#FFFFFF', name: 'Sky' },
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };
