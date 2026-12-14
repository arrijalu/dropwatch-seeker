/**
 * Penjaga Kiriman guard backend — SIWS service + watcher registry.
 *
 * Minimal HTTP surface (loopback only; public HTTPS terminates at Caddy):
 *   GET  /healthz | /health
 *   POST /api/siws/challenge  { installationId }            -> issued SIWS challenge
 *   POST /api/siws/verify     { requestId, installationId,  -> Ed25519 verification result
 *                              payload, signedMessage, signature }
 *                              On success also returns a short-lived sessionToken.
 *   POST /api/watcher/register { sessionToken }             -> watcher registration
 *                              (only for a SIWS-verified session; idempotent per address)
 *   GET  /api/watcher/status   Authorization: Bearer <sessionToken>
 *
 * No generic CoinGecko proxy is exposed. The CoinGecko key (when configured)
 * stays backend-only; the watcher poll currently records registration
 * liveness and reports upstream state honestly instead of fabricating data.
 *
 * Every verification attempt writes one log line:
 *   [siws] VERIFIED   requestId=... installation=... address=... ts=...
 *   [siws] REJECTED   requestId=... reason=... ts=...
 */

import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { sendArrivalNotification } from './fcm-sender.ts';
import { issueChallenge, verifySignInResult } from './siws.ts';

const PORT = Number(process.env.GUARD_PORT ?? 8787);
const LOG_FILE = process.env.GUARD_LOG_FILE ?? new URL('../guard.log', import.meta.url).pathname;
const WATCHER_FILE = process.env.WATCHER_FILE ?? new URL('../watchers.json', import.meta.url).pathname;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const WATCHER_POLL_MS = 60_000;
const UPSTREAM_CONFIGURED = Boolean(process.env.COINGECKO_API_KEY || process.env.BRIDGE_SECRET_FILE);
const BRIDGE_SECRET_FILE = process.env.BRIDGE_SECRET_FILE ?? '';
const VERDICT_FILE = process.env.VERDICT_FILE ?? new URL('../verdicts.json', import.meta.url).pathname;
type VerdictEvent = { event_id: string; bodyHash: string; state: string; fcmMessageId?: string; receivedAt: string };
const verdictEvents = new Map<string, VerdictEvent>();
try {
  if (existsSync(VERDICT_FILE)) for (const e of JSON.parse(readFileSync(VERDICT_FILE, 'utf8'))) verdictEvents.set(e.event_id, e);
} catch { /* start empty */ }
function persistVerdicts() {
  try { writeFileSync(VERDICT_FILE, JSON.stringify([...verdictEvents.values()], null, 2) + '\n'); } catch { /* best effort */ }
}
function bridgeSecret(): string {
  try { return BRIDGE_SECRET_FILE ? readFileSync(BRIDGE_SECRET_FILE, 'utf8').trim() : ''; } catch { return ''; }
}

type Session = { address: string; installationId: string; expiresAtMs: number };
type Watcher = {
  address: string;
  installationId: string;
  registeredAt: string;
  lastPollAt: string | null;
  pollCount: number;
  fcmToken?: string;
  pushTokenAt?: string;
};

const sessions = new Map<string, Session>();
const watchers = new Map<string, Watcher>();

function loadWatchers() {
  try {
    if (!existsSync(WATCHER_FILE)) return;
    const parsed = JSON.parse(readFileSync(WATCHER_FILE, 'utf8')) as Watcher[];
    for (const watcher of parsed) watchers.set(watcher.address, watcher);
    console.log(`[watcher] loaded ${watchers.size} registration(s) from disk`);
  } catch (error) {
    console.error('[watcher] failed to load registrations:', error instanceof Error ? error.message : error);
  }
}

function persistWatchers() {
  try {
    writeFileSync(WATCHER_FILE, JSON.stringify([...watchers.values()], null, 2) + '\n');
  } catch (error) {
    console.error('[watcher] failed to persist registrations:', error instanceof Error ? error.message : error);
  }
}

function logLine(kind: 'VERIFIED' | 'REJECTED', fields: Record<string, string>) {
  const ts = new Date().toISOString();
  const parts = Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
  const line = `[siws] ${kind} ${parts} ts=${ts}`;
  console.log(line);
  try {
    appendFileSync(LOG_FILE, line + '\n');
  } catch {
    // logging to file is best-effort
  }
}

function readBody(req: import('node:http').IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64_000) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res: import('node:http').ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

// Per-IP rate limit. The guard binds loopback only and the sole caller is the
// local Caddy reverse proxy, so the first X-Forwarded-For hop set by Caddy is
// the real client; direct loopback callers fall back to remoteAddress.
const rateBuckets = new Map<string, { count: number; windowStartMs: number }>();
function rateLimited(req: import('node:http').IncomingMessage, limitPerMinute: number): boolean {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.windowStartMs >= 60_000) {
    rateBuckets.set(ip, { count: 1, windowStartMs: now });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limitPerMinute;
}

function sessionFromToken(token: unknown): Session | null {
  if (typeof token !== 'string' || !token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAtMs) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function bearerToken(req: import('node:http').IncomingMessage): string | null {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;
}

const server = createServer(async (req, res) => {
  const url = req.url ?? '/';

  try {
    if (req.method === 'GET' && (url === '/healthz' || url === '/health')) {
      sendJson(res, 200, { ok: true, service: 'guard', watchers: watchers.size });
      return;
    }

    if (req.method === 'POST' && url === '/api/siws/challenge') {
      if (rateLimited(req, 30)) {
        sendJson(res, 429, { error: 'rate-limited' });
        return;
      }
      const body = JSON.parse(await readBody(req)) as { installationId?: string };
      if (!body.installationId) {
        sendJson(res, 400, { error: 'installationId required' });
        return;
      }
      const challenge = issueChallenge(body.installationId);
      console.log(`[siws] ISSUED requestId=${challenge.requestId} installation=${challenge.installationId} ts=${challenge.issuedAt}`);
      sendJson(res, 200, challenge);
      return;
    }

    if (req.method === 'POST' && url === '/api/siws/verify') {
      if (rateLimited(req, 30)) {
        sendJson(res, 429, { error: 'rate-limited' });
        return;
      }
      const body = JSON.parse(await readBody(req)) as {
        requestId?: string;
        installationId?: string;
        payload?: Record<string, unknown>;
        signedMessage?: string;
        signature?: string;
      };
      if (!body.requestId || !body.installationId || !body.payload || !body.signedMessage || !body.signature) {
        sendJson(res, 400, { error: 'requestId, installationId, payload, signedMessage, signature required' });
        return;
      }
      const result = verifySignInResult({
        requestId: body.requestId,
        installationId: body.installationId,
        payload: body.payload,
        signedMessage: body.signedMessage,
        signature: body.signature,
      });
      logLine(result.ok ? 'VERIFIED' : 'REJECTED', {
        requestId: body.requestId,
        installation: body.installationId,
        ...(result.address ? { address: result.address } : {}),
        ...(result.ok ? {} : { reason: result.reason }),
      });
      if (!result.ok || !result.address) {
        sendJson(res, 401, { ok: false, reason: result.reason });
        return;
      }
      const sessionToken = randomBytes(32).toString('hex');
      sessions.set(sessionToken, {
        address: result.address,
        installationId: body.installationId,
        expiresAtMs: Date.now() + SESSION_TTL_MS,
      });
      sendJson(res, 200, {
        ok: true,
        reason: result.reason,
        address: result.address,
        sessionToken,
        watcher: { registered: watchers.has(result.address) },
      });
      return;
    }

    if (req.method === 'POST' && url === '/api/watcher/register') {
      if (rateLimited(req, 30)) {
        sendJson(res, 429, { error: 'rate-limited' });
        return;
      }
      const body = JSON.parse((await readBody(req)) || '{}') as { sessionToken?: string };
      const session = sessionFromToken(body.sessionToken ?? bearerToken(req));
      if (!session) {
        sendJson(res, 401, { ok: false, error: 'siws-session-required' });
        return;
      }
      const existing = watchers.get(session.address);
      const watcher: Watcher = existing ?? {
        address: session.address,
        installationId: session.installationId,
        registeredAt: new Date().toISOString(),
        lastPollAt: null,
        pollCount: 0,
      };
      watcher.installationId = session.installationId;
      watchers.set(session.address, watcher);
      persistWatchers();
      console.log(`[watcher] REGISTERED address=${watcher.address} ts=${watcher.registeredAt} existing=${Boolean(existing)}`);
      sendJson(res, 200, {
        ok: true,
        watcher: {
          address: watcher.address,
          registered: true,
          registeredAt: watcher.registeredAt,
          pollIntervalSec: WATCHER_POLL_MS / 1000,
          upstream: UPSTREAM_CONFIGURED ? 'coingecko-bridge' : 'not-configured',
        },
      });
      return;
    }


    if (req.method === 'POST' && url === '/api/watcher/push-token') {
      if (rateLimited(req, 30)) {
        sendJson(res, 429, { error: 'rate-limited' });
        return;
      }
      const body = JSON.parse((await readBody(req)) || '{}') as {
        sessionToken?: string;
        fcmToken?: string;
      };
      const session = sessionFromToken(body.sessionToken ?? bearerToken(req));
      if (!session) {
        sendJson(res, 401, { ok: false, error: 'siws-session-required' });
        return;
      }
      if (!body.fcmToken || body.fcmToken.length > 512) {
        sendJson(res, 400, { ok: false, error: 'fcmToken required (max 512 chars)' });
        return;
      }
      const watcher = watchers.get(session.address);
      if (!watcher) {
        sendJson(res, 409, { ok: false, error: 'watcher-not-registered' });
        return;
      }
      watcher.fcmToken = body.fcmToken;
      watcher.pushTokenAt = new Date().toISOString();
      persistWatchers();
      console.log(`[watcher] PUSH-TOKEN address=${watcher.address} ts=${watcher.pushTokenAt}`);
      sendJson(res, 200, { ok: true, pushTokenRegistered: true });
      return;
    }

    if (req.method === 'GET' && url === '/api/watcher/status') {
      const session = sessionFromToken(bearerToken(req));
      if (!session) {
        sendJson(res, 401, { ok: false, error: 'siws-session-required' });
        return;
      }
      const watcher = watchers.get(session.address);
      sendJson(res, 200, {
        ok: true,
        watcher: watcher
          ? {
              address: watcher.address,
              registered: true,
              registeredAt: watcher.registeredAt,
              lastPollAt: watcher.lastPollAt,
              pollCount: watcher.pollCount,
              upstream: UPSTREAM_CONFIGURED ? 'coingecko-bridge' : 'not-configured',
              pushTokenRegistered: Boolean(watcher.fcmToken),
            }
          : { registered: false },
      });
      return;
    }

    if (req.method === 'POST' && url === '/internal/v1/verdicts') {
      const raw = await readBody(req);
      if (raw.length > 16_384) { sendJson(res, 413, { ok: false, error: 'body-too-large' }); return; }
      const secret = bridgeSecret();
      const ts = String(req.headers['x-dw-timestamp'] ?? '');
      const sig = String(req.headers['x-dw-signature'] ?? '');
      const nowSec = Math.floor(Date.now() / 1000);
      if (!secret || !/^\d+$/.test(ts) || Math.abs(nowSec - Number(ts)) > 120) {
        sendJson(res, 401, { ok: false, error: 'bad-timestamp' }); return;
      }
      const bodyHash = createHash('sha256').update(raw).digest('hex');
      const expected = createHmac('sha256', secret)
        .update(`${ts}\nPOST\n/internal/v1/verdicts\n${bodyHash}`).digest('hex');
      const a = Buffer.from(expected); const b = Buffer.from(sig);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        sendJson(res, 401, { ok: false, error: 'bad-signature' }); return;
      }
      const ev = JSON.parse(raw) as Record<string, unknown>;
      const eventId = String(ev.event_id ?? '');
      const owner = String(ev.owner ?? '');
      const source = String(ev.source ?? '');
      if (!eventId || !owner || !['rpc_diff', 'fixture_diff'].includes(source)) {
        sendJson(res, 400, { ok: false, error: 'bad-event' }); return;
      }
      const prior = verdictEvents.get(eventId);
      if (prior) {
        if (prior.bodyHash !== bodyHash) { sendJson(res, 409, { ok: false, error: 'event-id-conflict' }); return; }
        sendJson(res, 200, { ok: true, duplicate: true, state: prior.state, fcmMessageId: prior.fcmMessageId ?? null });
        return;
      }
      const watcher = watchers.get(owner);
      if (!watcher) { sendJson(res, 403, { ok: false, error: 'watcher-not-enrolled' }); return; }
      if (!watcher.fcmToken) { sendJson(res, 403, { ok: false, error: 'no-push-token' }); return; }
      const rec: VerdictEvent = { event_id: eventId, bodyHash, state: 'pending', receivedAt: new Date().toISOString() };
      verdictEvents.set(eventId, rec); persistVerdicts();
      const label = source === 'fixture_diff' ? 'Simulated arrival \u00b7 live pool data' : 'New token detected \u00b7 live pool data';
      const mint = String(ev.mint ?? '');
      const verdict = String(ev.verdict ?? 'insufficient_data');
      const pool = (ev.pool ?? {}) as Record<string, unknown>;
      const reserve = typeof pool.reserve_in_usd === 'number' ? `$${Math.round(pool.reserve_in_usd).toLocaleString('en-US')}` : 'n/a';
      try {
        const result = await sendArrivalNotification({
          token: watcher.fcmToken,
          title: `DropWatch: ${verdict.replaceAll('_', ' ')}`,
          body: `${label}. Mint ${mint.slice(0, 4)}\u2026${mint.slice(-4)} deepest pool reserve ${reserve}. Tap for detail.`,
          arrivalId: eventId,
        }) as { name?: string };
        rec.state = 'accepted_by_fcm'; rec.fcmMessageId = result.name ?? '';
        persistVerdicts();
        console.log(`[verdict] ACCEPTED event=${eventId} source=${source} verdict=${verdict} fcm=${rec.fcmMessageId}`);
        sendJson(res, 202, { ok: true, state: rec.state, fcmMessageId: rec.fcmMessageId });
      } catch (error) {
        rec.state = 'failed'; persistVerdicts();
        console.error('[verdict] FCM failed:', error instanceof Error ? error.message : error);
        sendJson(res, 502, { ok: false, error: 'fcm-failed', state: rec.state });
      }
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (error) {
    console.error('[guard] error:', error instanceof Error ? error.message : error);
    sendJson(res, 500, { error: 'internal error' });
  }
});

loadWatchers();

// Watcher poll: registration-liveness tick every 60s. Upstream market polling
// only runs when a backend CoinGecko key is configured; until then the poll
// records itself honestly as upstream=not-configured (no fabricated data).
setInterval(() => {
  if (watchers.size === 0) return;
  const now = new Date().toISOString();
  for (const watcher of watchers.values()) {
    watcher.lastPollAt = now;
    watcher.pollCount += 1;
    console.log(
      `[watcher] POLL address=${watcher.address} count=${watcher.pollCount} upstream=${UPSTREAM_CONFIGURED ? 'coingecko-bridge' : 'not-configured'} ts=${now}`,
    );
  }
  persistWatchers();
}, WATCHER_POLL_MS).unref();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[guard] listening on http://127.0.0.1:${PORT} (log file: ${LOG_FILE})`);
});
