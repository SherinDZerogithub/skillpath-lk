/**
 * Short Holland (RIASEC) interest check used during onboarding.
 *
 * Three activity statements per type; each answer scores 0 (dislike), 1 (not sure) or 2 (like).
 * The three highest-scoring types form the student's code, e.g. "ICR", which is saved to the profile
 * (StudentProfile.riasec_code). Career hints are only suggestions shown beside the career list;
 * the student always chooses the target themselves.
 */
export type RiasecType = 'R' | 'I' | 'A' | 'S' | 'E' | 'C';

export const RIASEC_NAMES: Record<RiasecType, string> = {
  R: 'Realistic — hands-on, building and fixing things',
  I: 'Investigative — analysing, researching, solving puzzles',
  A: 'Artistic — designing and creating',
  S: 'Social — helping, teaching, supporting people',
  E: 'Enterprising — leading, persuading, starting things',
  C: 'Conventional — organising, checking, working with detail',
};

export const QUESTIONS: { type: RiasecType; text: string }[] = [
  { type: 'R', text: 'Setting up and configuring computers, servers or networks' },
  { type: 'I', text: 'Working out why a program gives the wrong answer' },
  { type: 'A', text: 'Designing how an app or website looks and feels' },
  { type: 'S', text: 'Explaining a difficult topic to a classmate' },
  { type: 'E', text: 'Leading a group project and making the final calls' },
  { type: 'C', text: 'Keeping files, data and documents neatly organised' },
  { type: 'R', text: 'Assembling hardware or IoT devices' },
  { type: 'I', text: 'Finding patterns in data or experiment results' },
  { type: 'A', text: 'Making posters, videos or illustrations' },
  { type: 'S', text: 'Volunteering or mentoring junior students' },
  { type: 'E', text: 'Pitching an idea to win support or funding' },
  { type: 'C', text: 'Following a checklist carefully so nothing is missed' },
  { type: 'R', text: 'Automating repetitive tasks with scripts and tools' },
  { type: 'I', text: 'Reading research papers about new technology' },
  { type: 'A', text: 'Writing stories, blogs or creative content' },
  { type: 'S', text: 'Working in a team where everyone supports each other' },
  { type: 'E', text: 'Starting a society, club or small business' },
  { type: 'C', text: 'Testing something step by step to make sure it works' },
];

export const ANSWERS = [
  { value: 2, label: 'Like' },
  { value: 1, label: 'Not sure' },
  { value: 0, label: 'Dislike' },
];

export function scoreRiasec(answers: Record<number, number>): { code: string; scores: Record<RiasecType, number> } {
  const scores: Record<RiasecType, number> = { R: 0, I: 0, A: 0, S: 0, E: 0, C: 0 };
  QUESTIONS.forEach((q, i) => {
    scores[q.type] += answers[i] ?? 0;
  });
  const order: RiasecType[] = ['R', 'I', 'A', 'S', 'E', 'C']; // stable tie-break in Holland's order
  const code = [...order].sort((a, b) => scores[b] - scores[a] || order.indexOf(a) - order.indexOf(b)).slice(0, 3).join('');
  return { code, scores };
}

/** Rough interest fit per target career (by display name), following typical O*NET interest profiles for these roles. */
const CAREER_INTERESTS: Record<string, RiasecType[]> = {
  'Software Engineer': ['I', 'C', 'R'],
  'Web Developer': ['I', 'A', 'C'],
  'Mobile Developer': ['I', 'A', 'C'],
  'QA Engineer': ['C', 'I', 'R'],
  'Data Analyst': ['C', 'I', 'E'],
  'Data Scientist': ['I', 'C', 'A'],
  'AI Engineer': ['I', 'R', 'C'],
  'Cloud Engineer': ['R', 'I', 'C'],
  'DevOps Engineer': ['R', 'C', 'I'],
  'Cybersecurity Engineer': ['I', 'C', 'R'],
};

/** 0..1 overlap between the student's code and a career's interest profile (first letters weigh more). */
export function interestFit(code: string | null | undefined, careerName: string): number | null {
  const profile = CAREER_INTERESTS[careerName];
  if (!code || !profile) return null;
  const weights = [3, 2, 1];
  let score = 0;
  code.split('').forEach((t, i) => {
    const j = profile.indexOf(t as RiasecType);
    if (j >= 0) score += weights[i] * weights[j];
  });
  return score / 14; // 3*3 + 2*2 + 1*1 = perfect match
}
