/** Rules for the Profile "Details" form. They match the web Settings page and the backend's PATCH /profile checks. */

export const MAX_NAME_LENGTH = 200; // users.full_name is String(200)
const GITHUB_USERNAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const POSTAL_CODE = /^\d{5}$/;

export type DetailsDraft = { name: string; github: string; postal: string };

const GITHUB_PROFILE_URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)\/?(?:[?#].*)?$/i;

/** "@serini" or a pasted "https://github.com/serini" become "serini"; anything else is left to the pattern check. */
export function cleanGithubUsername(raw: string) {
  const v = raw.trim();
  return (GITHUB_PROFILE_URL.exec(v)?.[1] ?? v).replace(/^@/, '');
}

/** The values PATCH /profile receives: trimmed, the GitHub name cleaned as above, empty → null. */
export function normaliseDetails(d: DetailsDraft) {
  return {
    full_name: d.name.trim() || null,
    github_username: cleanGithubUsername(d.github) || null,
    postal_code: d.postal.trim() || null,
  };
}

export function detailsErrors(d: DetailsDraft) {
  const n = normaliseDetails(d);
  return {
    name: n.full_name && n.full_name.length > MAX_NAME_LENGTH ? `Your name can be at most ${MAX_NAME_LENGTH} characters.` : undefined,
    github: n.github_username && !GITHUB_USERNAME.test(n.github_username) ? "That doesn't look like a GitHub username." : undefined,
    postal: n.postal_code && !POSTAL_CODE.test(n.postal_code) ? 'Sri Lankan postal codes have 5 digits.' : undefined,
  };
}
