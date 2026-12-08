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
};

export async function fetchSiwsChallenge(installationId: string): Promise<SiwsChallenge> {
  const response = await fetch(`${GUARD_API_BASE_URL}/api/siws/challenge`, {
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
  const response = await fetch(`${GUARD_API_BASE_URL}/api/siws/verify`, {
    body: JSON.stringify(input),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });

  return (await response.json()) as SiwsVerification;
}