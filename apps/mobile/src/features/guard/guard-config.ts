import Constants from 'expo-constants';

/**
 * Base URL of the guard backend (services/guard), public HTTPS origin.
 *
 * Overridable at build time via app.json `expo.extra.guardApiBaseUrl`.
 * The value must be HTTPS: cleartext/localhost fallbacks are rejected so a
 * release build can never silently talk to an emulator loopback alias.
 */
const configured = (Constants.expoConfig?.extra as { guardApiBaseUrl?: string } | undefined)
  ?.guardApiBaseUrl;

const DEFAULT_GUARD_API_BASE_URL = 'https://penjaga.40-160-99-102.sslip.io';

function resolveGuardApiBaseUrl(): string {
  const value = configured ?? DEFAULT_GUARD_API_BASE_URL;
  if (!value.startsWith('https://')) {
    throw new Error(`guardApiBaseUrl must be an https:// URL, got: ${value}`);
  }
  return value.replace(/\/$/, '');
}

export const GUARD_API_BASE_URL: string = resolveGuardApiBaseUrl();
