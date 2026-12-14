import { GUARD_API_BASE_URL } from '../guard-config';

export type SiwsChallenge = {
  requestId: string;
  installationId: string;
  domain: string;
  uri: string;
  statement: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
};

export type SiwsVerification = {
  ok: boolean;
  reason: string;
  address?: string;
  sessionToken?: string;
  watcher?: { registered: boolean };
};

export type WatcherRegistration = {
  ok: boolean;
  watcher?: {
    address: string;
    registered: boolean;
    registeredAt: string;
    pollIntervalSec: number;
    upstream: string;
  };
  error?: string;
};


/**
 * Fetch with bounded retry on transport errors only (DNS/connect failures
 * seen on emulator and flaky networks). HTTP responses are never retried:
 * a verify that reached the backend consumed its nonce exactly once.
 */
async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetch(url, init);
    } catch (error) {
      lastError = error;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function fetchSiwsChallenge(installationId: string): Promise<SiwsChallenge> {
  const response = await fetchWithRetry(`${GUARD_API_BASE_URL}/api/siws/challenge`, {
    body: JSON.stringify({ installationId }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });

  if (!response.ok) {
    throw new Error(`Guard challenge request failed (HTTP ${response.status})`);
  }

  return (await response.json()) as SiwsChallenge;
}

export async function postSiwsVerify(input: {
  requestId: string;
  installationId: string;
  payload: Record<string, unknown>;
  signedMessage: string;
  signature: string;
}): Promise<SiwsVerification> {
  const response = await fetchWithRetry(`${GUARD_API_BASE_URL}/api/siws/verify`, {
    body: JSON.stringify(input),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });

  return (await response.json()) as SiwsVerification;
}

/**
 * Register the backend watcher for a SIWS-verified session. The app may only
 * show "Dijaga" after this succeeds; a verified signature alone is not enough.
 */
export async function registerWatcher(sessionToken: string): Promise<WatcherRegistration> {
  const response = await fetchWithRetry(`${GUARD_API_BASE_URL}/api/watcher/register`, {
    body: JSON.stringify({ sessionToken }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });

  return (await response.json()) as WatcherRegistration;
}

/** Attach the FCM device token to the verified watcher (push target). */
export async function registerPushToken(
  sessionToken: string,
  fcmToken: string,
): Promise<{ ok: boolean; error?: string }> {
  const response = await fetchWithRetry(`${GUARD_API_BASE_URL}/api/watcher/push-token`, {
    body: JSON.stringify({ sessionToken, fcmToken }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });
  return (await response.json()) as { ok: boolean; error?: string };
}
