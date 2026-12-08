/**
 * SIWS self-test for the guard backend (Day-1 gate evidence).
 *
 * Simulates a wallet: generates an Ed25519 keypair, requests a challenge,
 * signs the SIWS message, posts the result back, then checks:
 *   1. valid signature            -> VERIFIED
 *   2. replay of same requestId   -> REJECTED (nonce consumed once)
 *   3. tampered payload (nonce)   -> REJECTED (payload mismatch)
 *
 * Run: node --experimental-strip-types scripts/selftest-siws.ts
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { randomBytes } from 'node:crypto';

const BASE = process.env.GUARD_API_BASE_URL ?? 'http://127.0.0.1:8787';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Encode(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) num = num * 256n + BigInt(b);
  let out = '';
  while (num > 0n) {
    out = B58[Number(num % 58n)] + out;
    num /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = '1' + out;
    else break;
  }
  return out;
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

async function post(path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function main() {
  // Fake wallet keypair.
  const secret = randomBytes(32);
  const publicKey = ed25519.getPublicKey(secret);
  const address = base58Encode(publicKey);
  const installationId = 'selftest-' + randomBytes(6).toString('hex');

  // 1. challenge
  const challengeRes = await post('/api/siws/challenge', { installationId });
  const challenge = challengeRes.json as Record<string, string>;
  console.log('challenge:', challenge.requestId, 'nonce:', challenge.nonce);

  // SIWS message the wallet would sign (canonical EIP-4361/CAIP-122 shape).
  const message = [
    `${challenge.domain} wants you to sign in with your Solana account:`,
    address,
    '',
    challenge.statement,
    '',
    `URI: ${challenge.uri}`,
    'Version: 1',
    `Chain ID: ${challenge.chainId}`,
    `Nonce: ${challenge.nonce}`,
    `Issued At: ${challenge.issuedAt}`,
  ].join('\n');
  const signedMessage = new TextEncoder().encode(message);
  const signature = ed25519.sign(signedMessage, secret);

  const payload = {
    address,
    chainId: challenge.chainId,
    domain: challenge.domain,
    expirationTime: challenge.expirationTime,
    issuedAt: challenge.issuedAt,
    nonce: challenge.nonce,
    notBefore: challenge.issuedAt,
    requestId: challenge.requestId,
    statement: challenge.statement,
    uri: challenge.uri,
    version: '1',
  };

  // 2. valid signature -> VERIFIED
  const ok = await post('/api/siws/verify', {
    requestId: challenge.requestId,
    installationId,
    payload,
    signedMessage: b64(signedMessage),
    signature: b64(signature),
  });
  console.log('verify#1 (valid):', ok.status, JSON.stringify(ok.json));

  // 3. replay -> REJECTED (nonce consumed once)
  const replay = await post('/api/siws/verify', {
    requestId: challenge.requestId,
    installationId,
    payload,
    signedMessage: b64(signedMessage),
    signature: b64(signature),
  });
  console.log('verify#2 (replay):', replay.status, JSON.stringify(replay.json));

  // 4. fresh challenge, tampered nonce -> REJECTED
  const challenge2 = (await post('/api/siws/challenge', { installationId })).json as Record<string, string>;
  const tampered = { ...payload, requestId: challenge2.requestId, nonce: 'WRONGNONCE0000000' };
  const sig2 = ed25519.sign(signedMessage, secret);
  const tamperedRes = await post('/api/siws/verify', {
    requestId: challenge2.requestId,
    installationId,
    payload: tampered,
    signedMessage: b64(signedMessage),
    signature: b64(sig2),
  });
  console.log('verify#3 (tampered nonce):', tamperedRes.status, JSON.stringify(tamperedRes.json));

  // 5. fresh challenge, wrong signer key -> REJECTED (ed25519-invalid)
  const challenge3 = (await post('/api/siws/challenge', { installationId })).json as Record<string, string>;
  const message3 = [
    `${challenge3.domain} wants you to sign in with your Solana account:`,
    address,
    '',
    challenge3.statement,
    '',
    `URI: ${challenge3.uri}`,
    'Version: 1',
    `Chain ID: ${challenge3.chainId}`,
    `Nonce: ${challenge3.nonce}`,
    `Issued At: ${challenge3.issuedAt}`,
  ].join('\n');
  const signedMessage3 = new TextEncoder().encode(message3);
  const wrongSecret = randomBytes(32);
  const wrongSig = ed25519.sign(signedMessage3, wrongSecret);
  const wrongRes = await post('/api/siws/verify', {
    requestId: challenge3.requestId,
    installationId,
    payload: { ...payload, requestId: challenge3.requestId, nonce: challenge3.nonce, issuedAt: challenge3.issuedAt },
    signedMessage: b64(signedMessage3),
    signature: b64(wrongSig),
  });
  console.log('verify#4 (wrong signer):', wrongRes.status, JSON.stringify(wrongRes.json));
}

await main();