import Constants from 'expo-constants';

/**
 * Build variant from app.config.ts (extra.variant): development | preview | production.
 * Kept in its own module (no app imports) so src/api/client.ts can use it without an import cycle;
 * src/lib/config.ts re-exports it for the rest of the app.
 */
export const appVariant: string = (Constants.expoConfig?.extra?.variant as string | undefined) ?? 'development';

/** Production builds only talk to https:// servers (cleartext HTTP is also off at the Android level). */
export const isProduction = appVariant === 'production';
