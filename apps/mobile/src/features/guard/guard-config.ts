import Constants from 'expo-constants';

/**
 * Base URL of the guard backend (services/guard).
 *
 * Overridable at build time via app.json `expo.extra.guardApiBaseUrl`.
 * Default targets the Android emulator's host loopback alias (10.0.2.2).
 */
export const GUARD_API_BASE_URL: string =
  (Constants.expoConfig?.extra as { guardApiBaseUrl?: string } | undefined)?.guardApiBaseUrl ??
  'http://10.0.2.2:8787';