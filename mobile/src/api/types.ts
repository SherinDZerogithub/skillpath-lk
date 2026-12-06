/** Response and request shapes of the SkillPath LK FastAPI backend (backend/app/routers). */

export type Role = 'student' | 'cgu' | 'it_admin';
export type SkillSource = 'manual' | 'github' | 'linkedin' | 'certificate';
export type MilestoneStatus = 'not_started' | 'in_progress' | 'completed';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type RequestStatus = 'requested' | 'accepted' | 'declined' | 'completed' | 'cancelled';
export type ListingMode = 'online' | 'in_person' | 'both';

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
  skills: ProfileSkill[];
}

export interface ProfileUpdate {
  full_name?: string | null;
  github_username?: string | null;
  target_occupation_uri?: string | null;
  riasec_code?: string | null;
  postal_code?: string | null;
  research_consent?: boolean;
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
  median_min_lkr: number | null;
  median_max_lkr: number | null;
  sources: string[];
  sufficient: boolean;
  includes_demo: boolean;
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
}

export interface ListingIn {
  skill_uri: string;
  title: string;
  description: string;
  price_lkr: number;
  mode: ListingMode;
}

export interface SessionRequestRow {
  id: number;
  listing_id: number;
  listing_title: string;
  status: RequestStatus;
  role: 'tutor' | 'learner';
  note: string | null;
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

export interface AdminUser {
  id: number;
  email: string;
  role: Role;
  active: boolean;
}
