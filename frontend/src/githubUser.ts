/** GitHub usernames: letters, digits and hyphens, starting with a letter or digit, at most 39 characters. */
export const GITHUB_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const URL_RE = /^\s*(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i;

/**
 * Removes what people paste in front of a username: a leading "@" or a github.com/ URL
 * (with or without https://, www. or a trailing slash). Leaves the rest as typed, so it is
 * safe to run on every keystroke; use cleanGithubUser for the final value.
 */
export function stripGithubPrefix(raw: string): string {
  const url = raw.match(URL_RE);
  if (url) return url[1];
  return raw.replace(/^\s*@/, "");
}

/** The username to save or scan: prefix stripped and surrounding spaces trimmed. */
export function cleanGithubUser(raw: string): string {
  return stripGithubPrefix(raw).trim();
}

export function isValidGithubUser(name: string): boolean {
  return GITHUB_USER_RE.test(name);
}
