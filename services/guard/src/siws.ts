/**
 * SIWS (Sign In With Solana) challenge issuing + verification for the
 * DropWatch guard.
 *
 * sign = tanda tangan pesan (SIWS), bukan transaksi
 *
 * Flow:
 * 1. App requests a challenge. Backend issues domain/uri/statement/nonce(16 bytes)/issuedAt
 *    with a 5-minute expiry, bound to the installation session id.
 * 2. App calls MWA `authorize`/`signIn` with the server payload (chain solana:mainnet).
 * 3. App posts the sign_in_result (exact signed message bytes + signature) back.
 * 4. Backend verifies Ed25519 against the exact signed bytes, matches domain/uri/nonce/time
 *    against what it issued, checks the signer address, consumes the nonce once atomically,
 *    and logs the outcome.
 */

import { randomBytes } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';

export const SIWS_DOMAIN = process.env.SIWS_DOMAIN ?? 'penjaga.40-160-99-102.sslip.io';
export const SIWS_URI = process.env.SIWS_URI ?? 'https://penjaga.40-160-99-102.sslip.io/siws';
export const SIWS_STATEMENT = 'Aktivasi penjagaan DropWatch. Tidak mengirim transaksi.';
export const SIWS_CHAIN_ID = 'solana:mainnet';
export const SIWS_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const SIWS_NONCE_BYTES = 16;

export type SiwsChallenge = {
  requestId: string;
  installationId: string;
  domain: string;
  uri: string;
  statement: string;
  chainId: string;
  nonce: string; // hex of 16 random bytes (alphanumeric: MWA SignInWithSolana rejects -/_ in nonce)
  issuedAt: string; // ISO 8601
  expirationTime: string; // ISO 8601, issuedAt + 5 min
};

type StoredChallenge = SiwsChallenge & { expiresAtMs: number; consumed: boolean };

const challenges = new Map<string, StoredChallenge>();

export function issueChallenge(installationId: string): SiwsChallenge {
  if (!installationId || installationId.length > 128) {
    throw new Error('installationId required (max 128 chars)');
  }
  const requestId = randomBytes(16).toString('hex');
  const issuedAtMs = Date.now();
  const challenge: SiwsChallenge = {
    requestId,
    installationId,
    domain: SIWS_DOMAIN,
    uri: SIWS_URI,
    statement: SIWS_STATEMENT,
    chainId: SIWS_CHAIN_ID,
    nonce: randomBytes(SIWS_NONCE_BYTES).toString('hex'),
    issuedAt: new Date(issuedAtMs).toISOString(),
    expirationTime: new Date(issuedAtMs + SIWS_EXPIRY_MS).toISOString(),
  };
  for (const [id, stored] of challenges) { if (Date.now() > stored.expiresAtMs) challenges.delete(id); }
  if (challenges.size >= 1000) throw new Error('too many active challenges');
  challenges.set(requestId, {
    ...challenge,
    expiresAtMs: issuedAtMs + SIWS_EXPIRY_MS,
    consumed: false,
  });
  return challenge;
}

export type SiwsVerifyRequest = {
  requestId: string;
  installationId: string;
  payload: Record<string, unknown>;
  signedMessage: string; // base64 of the exact signed message bytes
  signature: string; // base64 of the Ed25519 signature
};

export type SiwsVerifyResult = {
  ok: boolean;
  reason: string;
  address?: string;
};

/**
 * Verify a sign_in_result. The nonce is consumed atomically exactly once per
 * requestId, regardless of the verification outcome (replay protection).
 */
export function verifySignInResult(req: SiwsVerifyRequest): SiwsVerifyResult {
  const challenge = challenges.get(req.requestId);
  if (!challenge) {
    return fail('unknown-or-already-consumed-request');
  }
  // Atomically consume: mark + delete under a single synchronous step.
  challenges.delete(req.requestId);

  if (challenge.installationId !== req.installationId) {
    return fail('installation-session-mismatch');
  }
  if (Date.now() > challenge.expiresAtMs) {
    return fail('challenge-expired');
  }

  const p = req.payload ?? {};
  const mismatch =
    p.domain !== challenge.domain ||
    p.uri !== challenge.uri ||
    p.statement !== challenge.statement ||
    p.nonce !== challenge.nonce ||
    p.issuedAt !== challenge.issuedAt ||
    p.chainId !== challenge.chainId;
  if (mismatch) {
    return fail('payload-does-not-match-issued-challenge');
  }

  let signedMessage: Uint8Array;
  let signature: Uint8Array;
  try {
    signedMessage = base64Decode(req.signedMessage);
    signature = base64Decode(req.signature);
  } catch {
    return fail('malformed-signed-message-or-signature');
  }

  const address = typeof p.address === 'string' ? p.address : '';
  if (!address) {
    return fail('missing-address-in-payload');
  }

  let publicKey: Uint8Array;
  try {
    publicKey = base58Decode(address);
  } catch {
    return fail('invalid-address-base58');
  }

  let valid = false;
  try {
    valid = ed25519.verify(signature, signedMessage, publicKey);
  } catch {
    valid = false;
  }
  if (!valid) {
    return fail('ed25519-signature-invalid');
  }

  // The signed bytes must actually carry the challenge fields (defense in depth:
  // catches a wallet that signs something other than the SIWS message).
  const messageText = new TextDecoder().decode(signedMessage);
  const carries = [challenge.domain, challenge.uri, challenge.statement, challenge.nonce, address].every(
    (field) => messageText.includes(field),
  );
  if (!carries) {
    return fail('signed-message-missing-challenge-fields');
  }

  return { ok: true, reason: 'ed25519-valid', address };
}

function fail(reason: string): SiwsVerifyResult {
  return { ok: false, reason };
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function base64Decode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return new Uint8Array(Buffer.from(normalized, 'base64'));
}

const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Decode a base58btc string to raw bytes (Solana addresses are base58 of 32 bytes). */
function base58Decode(value: string): Uint8Array {
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(value)) {
    throw new Error('invalid base58 characters');
  }
  let num = 0n;
  for (const char of value) {
    const index = B58_ALPHABET.indexOf(char);
    if (index < 0) throw new Error('invalid base58 character');
    num = num * 58n + BigInt(index);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  // Leading '1's encode leading zero bytes.
  let leadingOnes = 0;
  for (const char of value) {
    if (char === '1') leadingOnes += 1;
    else break;
  }
  const out = new Uint8Array(leadingOnes + bytes.length);
  out.set(bytes, leadingOnes);
  return out;
}