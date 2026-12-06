/**
 * Hands a listing from the search list to its detail screen. The backend has no "get one listing"
 * route, so the detail screen shows the row the student tapped.
 */
import type { Listing } from '@/api/types';

const listings = new Map<number, Listing>();

export const rememberListings = (rows: Listing[]) => rows.forEach((l) => listings.set(l.id, l));
export const listingById = (id: number) => listings.get(id);
