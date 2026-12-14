/** One function per backend route. Paths match backend/app/routers/*.py (all under /api). */
import { api, fileForm, PickedFile } from './client';
import type {
  AdminUser, ChatMessage, CompareRow, ConfirmItem, DemoStatus, ExtractionResult, GapResult, Health, Listing, ListingIn, MyListing,
  MarketplaceLocation, Me, MilestoneStatus, Occupation, OnetProfile, Profile, ProfileUpdate, RequestStatus, ReviewHistoryRow, ReviewQueue, ReviewStatus, Role, Roadmap,
  SalaryBenchmark, SalarySummary, SessionRequestRow, Skill, TokenOut, PublicConfig,
} from './types';

// ---- system ----
export const health = () => api<Health>('GET', '/health', { timeoutMs: 8000 });
export const config = () => api<PublicConfig>('GET', '/config');
// Kept for existing screens that read research consent configuration separately.
export const publicConfig = config;
export const demoStatus = () => api<DemoStatus>('GET', '/demo-status');

// ---- auth (routers/auth.py) ----
export const requestOtp = (email: string) => api<{ detail: string }>('POST', '/auth/request-otp', { body: { email } });
export const verifyOtp = (email: string, code: string) =>
  api<TokenOut>('POST', '/auth/verify-otp', { body: { email, code } });
export const me = (timeoutMs?: number) => api<Me>('GET', '/auth/me', timeoutMs ? { timeoutMs } : undefined);

// ---- profile (routers/profile.py) ----
export const getProfile = () => api<Profile>('GET', '/profile');
export const updateProfile = (body: ProfileUpdate) => api<{ ok: boolean }>('PATCH', '/profile', { body });
export const exportProfile = () => api<Record<string, unknown>>('GET', '/profile/export');
/** 403 for CGU / IT admin accounts, 422 unless confirm is exactly "DELETE". */
export const deleteAccount = (confirm: string) => api<{ ok: boolean }>('DELETE', '/profile/account', { body: { confirm } });
export const addSkill = (skill_uri: string) => api<{ ok: boolean }>('POST', '/profile/skills', { body: { skill_uri } });
export const removeSkill = (skill_uri: string) =>
  api<{ ok: boolean }>('DELETE', '/profile/skills', { query: { skill_uri } });

// Extraction can take a while (GitHub API calls, DistilBERT on CPU).
const SLOW = 120000;
export const extractGithub = (username?: string, refresh = false) =>
  api<ExtractionResult>('POST', '/profile/extract/github', { body: { username, refresh }, timeoutMs: SLOW });
export const extractLinkedinText = (text: string) =>
  api<ExtractionResult>('POST', '/profile/extract/linkedin', { body: { text }, timeoutMs: SLOW });
export const extractLinkedinFile = (file: PickedFile) =>
  api<ExtractionResult>('POST', '/profile/extract/linkedin/file', { form: fileForm(file), timeoutMs: SLOW });
export const extractCertificate = (file: PickedFile) =>
  api<ExtractionResult>('POST', '/profile/extract/certificate', { form: fileForm(file), timeoutMs: SLOW });
export const confirmMany = (items: ConfirmItem[]) =>
  api<{ ok: boolean; added: number }>('POST', '/profile/skills/confirm-many', { body: { items } });

export const getMilestones = (occupation_uri: string) =>
  api<Record<string, MilestoneStatus>>('GET', '/profile/milestones', { query: { occupation_uri } });
export const setMilestone = (occupation_uri: string, skill_uri: string, status: MilestoneStatus) =>
  api<{ ok: boolean }>('PUT', '/profile/milestones', { body: { occupation_uri, skill_uri, status } });

// ---- careers + graph (routers/careers.py) ----
export const searchSkills = (q: string) => api<Skill[]>('GET', '/skills/search', { query: { q } });
export const careers = (targets_only = true) => api<Occupation[]>('GET', '/careers', { query: { targets_only } });
export const gap = (occupation_uri: string) => api<GapResult>('GET', '/careers/gap', { query: { occupation_uri } });
export const compare = () => api<CompareRow[]>('GET', '/careers/compare');
export const roadmap = (occupation_uri: string, include_optional = false) =>
  api<Roadmap>('GET', '/careers/roadmap', { query: { occupation_uri, include_optional } });
export const suggestResource = (body: { title: string; url: string; skill_uri: string; why?: string }) =>
  api<{ id: number }>('POST', '/resources/suggest', { body });
export const salary = (occupation_uri: string) =>
  api<SalarySummary[]>('GET', '/careers/salary', { query: { occupation_uri } });
export const salaryBenchmark = () => api<SalaryBenchmark>('GET', '/careers/salary/benchmark');
/** Highest sufficient median across all careers, so every career's bars share one scale (as on web). */
export const onet = (occupation_uri: string) =>
  api<OnetProfile>('GET', '/careers/onet', { query: { occupation_uri } });

export const salaryScale = () => api<{ max_lkr: number | null }>('GET', '/careers/salary/scale');
export const graphStats = () => api<Record<string, number>>('GET', '/graph/stats');

// ---- marketplace (routers/marketplace.py) ----
export const marketplaceLocation = () => api<MarketplaceLocation>('GET', '/marketplace/location');
export const searchListings = (f: { skill_uri?: string; max_price_lkr?: number; within_km?: number }) =>
  api<Listing[]>('GET', '/marketplace/listings', { query: f });
export const myListings = () => api<MyListing[]>('GET', '/marketplace/listings/mine');
export const getListing = (id: number) => api<Listing>('GET', `/marketplace/listings/${id}`);
export const updateListing = (id: number, body: Partial<Pick<MyListing, 'title' | 'description' | 'mode' | 'price_lkr' | 'status'>>) =>
  api<MyListing>('PATCH', `/marketplace/listings/${id}`, { body });
export const createListing = (body: ListingIn) => api<{ id: number }>('POST', '/marketplace/listings', { body });
export const requestSession = (listingId: number, note?: string, proposed_time?: string) =>
  api<{ id: number }>('POST', `/marketplace/listings/${listingId}/requests`, {
    body: { note: note || null, proposed_time: proposed_time || null },
  });
export const myRequests = () => api<SessionRequestRow[]>('GET', '/marketplace/requests');
export const setRequestStatus = (requestId: number, status: RequestStatus) =>
  api<{ ok: boolean }>('POST', `/marketplace/requests/${requestId}/status`, { query: { status } });
export const messages = (requestId: number) => api<ChatMessage[]>('GET', `/marketplace/requests/${requestId}/messages`);
export const sendMessage = (requestId: number, body: string) =>
  api<{ id: number }>('POST', `/marketplace/requests/${requestId}/messages`, { body: { body } });
export const report = (reason: string, target: { listing_id?: number; message_id?: number }) =>
  api<{ id: number }>('POST', '/marketplace/reports', { body: { reason, ...target } });

// ---- CGU (routers/admin.py, prefix /cgu) ----
export type ReviewKind = 'prerequisites' | 'salaries' | 'resources';
export const reviewQueue = () => api<ReviewQueue>('GET', '/cgu/queue');
export const reviewHistory = (limit = 50) => api<ReviewHistoryRow[]>('GET', '/cgu/history', { query: { limit } });
export const decide = (kind: ReviewKind, id: number, status: ReviewStatus, reason?: string) =>
  api<{ ok: boolean }>('POST', `/cgu/${kind}/${id}/decision`, { body: { status, reason: reason || null } });
export const hideListing = (id: number, reason?: string) => api<{ ok: boolean }>('POST', `/cgu/listings/${id}/hide`, { body: { reason: reason || null } });
export const closeReport = (id: number, outcome: 'actioned' | 'dismissed') =>
  api<{ ok: boolean }>('POST', `/cgu/reports/${id}`, { query: { outcome } });

// ---- IT Admin (routers/admin.py, prefix /it-admin) ----
export const adminUsers = () => api<AdminUser[]>('GET', '/it-admin/users');
export const setRole = (id: number, role: Role) => api<{ ok: boolean }>('POST', `/it-admin/users/${id}/role`, { body: { role } });
export const setActive = (id: number, active: boolean) =>
  api<{ ok: boolean }>('POST', `/it-admin/users/${id}/active`, { query: { active } });
export const addDepartment = (name: string, faculty: string) =>
  api<{ id: number }>('POST', '/it-admin/departments', { query: { name, faculty } });

export interface PrerequisiteIn {
  prerequisite_skill_uri: string; dependent_skill_uri: string; scope: string;
  evidence_url: string; evidence_location: string; rationale: string;
}
export interface SalaryIn {
  occupation_uri: string; job_title: string; experience_level: string; min_lkr?: number | null; max_lkr?: number | null;
  period: string; gross_or_net: string; observation_date: string; location?: string | null;
  source_name: string; source_url: string; method: string;
}
export interface ResourceIn {
  title: string; provider: string; url: string; skill_uri: string; is_local: boolean; cost_lkr?: number | null; page_checked?: string | null;
}
export const proposePrerequisite = (body: PrerequisiteIn) => api<{ id: number }>('POST', '/cgu/prerequisites', { body });
export const addSalary = (body: SalaryIn) => api<{ id: number }>('POST', '/cgu/salaries', { body });
export const addResource = (body: ResourceIn) => api<{ id: number }>('POST', '/cgu/resources', { body });
