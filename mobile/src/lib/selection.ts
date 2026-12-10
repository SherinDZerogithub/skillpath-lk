/**
 * Rows from the last search, kept so the listing detail screen can show the tapped row instantly
 * (React Query initialData). The detail screen always refetches GET /marketplace/listings/{id}, so this
 * is only a head start: after a reload it is empty and the screen simply loads the listing.
 */
import type { Listing } from '@/api/types';

const listings = new Map<number, Listing>();

export const rememberListings = (rows: Listing[]) => rows.forEach((l) => listings.set(l.id, l));
export const listingById = (id: number) => listings.get(id);
