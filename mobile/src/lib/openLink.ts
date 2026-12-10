import { Alert, Linking } from 'react-native';

/**
 * Opening links that come from stored data (student evidence, imported sources, CGU resources).
 *
 * Only http(s) is ever handed to Android: intent://, tel:, market://, file://, javascript: or our own
 * skillpathlk:// deep link must never be launched from a value someone else typed.
 *
 * We parse by hand rather than with `new URL()`: React Native's URL polyfill does not validate (it accepts
 * "not a url", throws an unrelated TypeError on some inputs) and its `href` rewrites the string.
 */
const HTTP_URL = /^(https?):\/\/(?:[^\s/?#@]*@)?(\[[0-9a-f:.]+\]|[^\s/?#:@[\]]+)(?::(\d{1,5}))?(?:[/?#]\S*)?$/i;

type Parsed = { href: string; host: string };

function parse(url: unknown): Parsed | null {
  if (typeof url !== 'string' && !(url instanceof String)) return null;
  const href = String(url).trim();
  // Control characters never belong in a link; a backslash is read as "/" by browsers, which would let
  // "https://evil.com\\@github.com" display one host and open another.
  if (!href || href.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(href)) return null;
  const m = HTTP_URL.exec(href);
  if (!m) return null;
  const host = m[2].toLowerCase().replace(/\.$/, '');
  // A hostname needs at least one real label; reject things like "https://..".
  if (!host || /^\.|\.\.|^-|-$/.test(host)) return null;
  if (m[3] && Number(m[3]) > 65535) return null;
  return { href, host };
}

/** The hostname of an http(s) URL ("github.com"), or null when it isn't a valid web address. */
export function linkHost(url: unknown): string | null {
  const host = parse(url)?.host ?? null;
  return host?.startsWith('www.') ? host.slice(4) : host;
}

const DOUBLE_TAP_MS = 1000;
let lastOpen = 0;

/**
 * Open a web link in the browser. Never rejects: an invalid address or a failure to launch
 * is reported to the user with an alert instead of an unhandled promise rejection.
 *
 * Linking.canOpenURL is deliberately not used as a gate: on Android 11+ it returns false for
 * https unless <queries> are declared in the manifest, which would block valid links.
 */
export async function openExternal(url: unknown): Promise<void> {
  const parsed = parse(url);
  if (!parsed) {
    Alert.alert("Can't open this link", "It isn't a valid web address.");
    return;
  }
  const now = Date.now();
  if (now - lastOpen < DOUBLE_TAP_MS) return;
  lastOpen = now;
  try {
    await Linking.openURL(parsed.href);
  } catch {
    Alert.alert("Can't open this link", 'No app on this phone could open it.');
  }
}
