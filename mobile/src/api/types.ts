/** Response and request shapes of the SkillPath LK FastAPI backend (backend/app/routers). */

export type Role = 'student' | 'cgu' | 'researcher' | 'it_admin';
export type SkillSource = 'manual' | 'github' | 'linkedin' | 'certificate';
export type MilestoneStatus = 'not_started' | 'in_progress' | 'completed';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type RequestStatus = 'requested' | 'accepted' | 'declined' | 'completed' | 'cancelled';
export type ListingMode = 'online' | 'in_person' | 'both';
export type AvatarColour = 'sun' | 'brand' | 'hib' | 'leaf' | 'sky';

export interface TokenOut {
  access_token: string;
  token_type: string;
  role: Role;
}

export interface Me {
  id: number;
  email: string;
  full_name: string | null;
  role: Role;
}

export interface ProfileSkill {
  skill_uri: string;
  label: string;
  source: SkillSource;
  confirmed: boolean;
  evidence_text: string | null;
}

export interface Profile {
  email: string;
  full_name: string | null;
  github_username: string | null;
  target_occupation_uri: string | null;
  riasec_code: string | null;
  postal_code: string | null;
  research_consent: boolean;
  research_consent_at: string | null;
  research_consent_version: string | null;
  avatar_colour: AvatarColour | null;
  department: string | null;
  faculty: string | null;
  skills: ProfileSkill[];
}

export interface ProfileUpdate {
  full_name?: string | null;
  github_username?: string | null;
  target_occupation_uri?: string | null;
  riasec_code?: string | null;
  postal_code?: string | null;
  research_consent?: boolean;
  avatar_colour?: AvatarColour | null;
}

export interface PublicConfig {
  allow_paid_sessions: boolean;
  research_info_url: string | null;
  research_consent_version: string;
}

export interface Skill {
  uri: string;
  label: string;
  skill_type: string;
}

export interface Occupation {
  uri: string;
  label: string;
  display_name: string;
  is_target: boolean;
}

export interface Evidence {
  source: string;
  ref: string;
  url: string | null;
  kind: 'skill' | 'language' | 'topic' | 'text';
  snippet: string;
}

export interface Suggestion {
  key: string;
  text: string;
  texts: string[];
  options: { uri: string; label: string }[];
  preferred: string[];
  confidence: number;
  method: string;
  mentions: number;
  evidence: Evidence[];
  source: string;
  ref: string;
}

export interface ExtractionResult {
  method: string;
  suggestions: Suggestion[];
  documents: { source: string; ref: string; url: string | null }[];
}

export interface ConfirmItem {
  skill_uri: string;
  source: SkillSource;
  evidence_text?: string | null;
  confidence?: number | null;
}

export interface GapResult {
  occupation_uri: string;
  essential_coverage: number;
  have_essential: Skill[];
  missing_essential: Skill[];
  have_optional: Skill[];
  missing_optional: Skill[];
}

export interface CompareRow {
  occupation_uri: string;
  display_name: string;
  essential_coverage: number;
  missing_essential: number;
}

export interface Resource {
  title: string;
  provider: string;
  url: string;
  is_local: boolean;
  cost_lkr: number | null;
}

export interface RoadmapSkill extends Skill {
  resources: Resource[];
}

export interface Roadmap {
  occupation_uri: string;
  essential_coverage: number;
  ordered_by_prerequisites: boolean;
  steps: RoadmapSkill[][];
}

export interface SalarySummary {
  occupation_uri: string;
  experience_level: string;
  observations: number;
  real_observations: number;
  demo_observations: number;
  median_min_lkr: number | null;
  median_max_lkr: number | null;
  sources: string[];
  sufficient: boolean;
  includes_demo: boolean;
  latest_observation: string | null;
  /** 'mixed' when the approved observations for this level use different periods. */
  period: 'month' | 'year' | 'mixed';
  gross_or_net: 'gross' | 'net' | 'mixed';
}

/** GET /careers/salary/benchmark: official averages, not pay for a job title. */
export interface SalaryBenchmark {
  reference_year: number;
  period: string;
  gross_or_net: string;
  figures: { benchmark_id: string; kind: string; label: string; mean_lkr: number; source_table: string; source_page: string }[];
  source_name: string;
  source_url: string;
  note: string;
}

/** GET /careers/onet: O*NET 30.3 evidence via the CGU-approved ESCO-O*NET mapping (backend services/onet.py). */
export interface OnetProfile {
  soc_code: string;
  title: string;
  description: string;
  job_zone: number | null;
  job_zone_name: string | null;
  job_zone_education: string | null;
  job_zone_experience: string | null;
  tasks: string[];
  in_demand_technologies: string[];
  hot_technologies: number;
  sample_titles: string[];
  top_skills: { name: string; importance: number }[];
  top_knowledge: { name: string; importance: number }[];
  top_abilities: { name: string; importance: number }[];
  related_titles: string[];
  mapping_note: string;
  attribution: string;
}

export interface Listing {
  id: number;
  title: string;
  description: string;
  price_lkr: number;
  mode: ListingMode;
  skill_uri: string;
  skill_label: string;
  area_label: string | null;
  distance_km: number | null;
  tutor: { name: string; department: string | null; avatar_colour: AvatarColour; sessions_completed: number };
}

export interface ListingIn {
  skill_uri: string;
  title: string;
  description: string;
  price_lkr: number;
  mode: ListingMode;
}

export interface MyListing extends ListingIn {
  id: number;
  skill_label: string;
  area_label: string | null;
  status: 'active' | 'hidden' | 'closed';
  created_at: string;
  open_requests: number;
}

export interface MarketplaceLocation {
  status: 'ok' | 'missing' | 'unknown';
  area_label: string | null;
}

export interface SessionRequestRow {
  id: number;
  listing_id: number;
  listing_title: string;
  status: RequestStatus;
  role: 'tutor' | 'learner';
  note: string | null;
  /** ISO 8601 with timezone, or null when the learner didn't propose a time. */
  proposed_time: string | null;
  other_name: string;
  other_avatar_colour: AvatarColour;
  price_lkr: number;
  /** Highest message id in this conversation, or null when there are no messages yet. */
  newest_message_id: number | null;
}

export interface ChatMessage {
  id: number;
  mine: boolean;
  body: string;
  created_at: string;
}

export interface DemoStatus {
  demo_data_loaded: boolean;
  counts: Record<string, number>;
}

export interface Health {
  status: string;
  graph_backend: string;
}

/** CGU queue rows are raw table rows (admin.row_dict). */
export type Row = Record<string, string | number | boolean | null>;

export interface ReviewQueue {
  prerequisites: Row[];
  salaries: Row[];
  resources: Row[];
  reports: Row[];
}

/** One recent CGU decision from GET /cgu/history. status: approved | rejected | actioned | dismissed | hidden … */
export interface ReviewHistoryRow {
  id: number;
  kind: string;
  target: string | null;
  status: string;
  reason: string | null;
  summary: string;
  reviewer_name: string;
  created_at: string | null;
}

export interface AdminUser {
  id: number;
  email: string;
  role: Role;
  active: boolean;
}
