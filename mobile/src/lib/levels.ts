/**
 * Levels and points.
 *
 * KEEP IN SYNC with the web app: frontend/src/ui.tsx (LEVELS, pointsFor, levelFor). The numbers, names
 * and labels must match so the same account shows the same level and points on web and mobile.
 */
import * as SecureStore from 'expo-secure-store';

export const LEVELS = [
  { name: 'Curious starter', from: 0 }, { name: 'Builder', from: 30 }, { name: 'Explorer', from: 90 },
  { name: 'Pathfinder', from: 180 }, { name: 'Trailblazer', from: 300 },
];

export interface PointInputs { evidenceSkills: number; roadmapDone: number; sessionsDone: number; hasGoal: boolean }

export function pointsFor(input: PointInputs): { total: number; parts: { label: string; points: number }[] } {
  const parts = [
    { label: 'Skills backed by GitHub, LinkedIn or a certificate', points: input.evidenceSkills * 10 },
    { label: 'Roadmap skills marked done', points: input.roadmapDone * 4 },
    { label: 'Peer sessions completed', points: input.sessionsDone * 15 },
    { label: 'Goal picked', points: input.hasGoal ? 5 : 0 },
  ];
  return { total: parts.reduce((sum, part) => sum + part.points, 0), parts };
}

export function levelFor(points: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].from) i++;
  const cur = LEVELS[i], nxt = LEVELS[i + 1];
  return { index: i + 1, name: cur.name, next: nxt, progress: nxt ? (points - cur.from) / (nxt.from - cur.from) : 1, toNext: nxt ? nxt.from - points : 0 };
}

/** Formulas shown in "How you earn points", in the same order as pointsFor().parts (web LevelCard). */
export function formulasFor(input: PointInputs, parts: { points: number }[]) {
  return [`${input.evidenceSkills} × 10 = ${parts[0].points}`, `${input.roadmapDone} × 4 = ${parts[1].points}`,
    `${input.sessionsDone} × 15 = ${parts[2].points}`, input.hasGoal ? '5' : '0'];
}

/** "a Builder" / "an Explorer", as in the web's level-up toast. */
export function withArticle(name: string) {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

// ---- last level seen, per user (so a level-up is celebrated once) ----
const seenKey = (userId: number) => `skillpath.level.seen.${userId}`;

export async function getLevelSeen(userId: number): Promise<number | null> {
  try {
    const v = await SecureStore.getItemAsync(seenKey(userId));
    return v ? Number(v) || null : null;
  } catch {
    return null;
  }
}

export async function setLevelSeen(userId: number, level: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(seenKey(userId), String(level));
  } catch {
    // Not critical: at worst the celebration shows again.
  }
}
