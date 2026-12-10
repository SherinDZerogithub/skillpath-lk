import type { RequestStatus } from '@/api/types';

// Peer-session rules shared with the web app (frontend/src/pages/Marketplace.tsx). The backend is the source of
// truth: ALLOWED_TRANSITIONS in backend/app/routers/marketplace.py rejects anything else with a 409. This copy
// only decides which buttons to show. The tutor accepts, declines and completes; the learner cancels.
// Keep all three in step.

/** Distance filter options in km; undefined means "Anywhere". Same as web. */
export const DISTANCES = [undefined, 5, 20, 50] as const;
export type Distance = (typeof DISTANCES)[number];
export const distanceLabel = (km: Distance) => (km === undefined ? 'Anywhere' : `Within ${km} km`);

export const TRANSITIONS: Record<RequestStatus, readonly RequestStatus[]> = {
  requested: ['accepted', 'declined', 'cancelled'],
  accepted: ['completed', 'cancelled'],
  completed: [],
  declined: [],
  cancelled: [],
};
export const canMove = (from: RequestStatus, to: RequestStatus) => TRANSITIONS[from]?.includes(to) ?? false;

/** Learner's cancel button: "Cancel request" before the tutor accepts, "Cancel session" after. */
export const cancelLabel = (status: RequestStatus) => (status === 'accepted' ? 'Cancel session' : 'Cancel request');
/** Confirmation shown before cancelling an accepted session (web uses the same text). */
export const cancelConfirm = (otherName: string) => `Cancel this session? ${otherName} will see it as cancelled.`;
