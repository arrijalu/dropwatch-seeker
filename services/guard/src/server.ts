/**
 * Penjaga Kiriman guard backend — Day-1 gate SIWS service.
 *
 * Minimal HTTP surface:
 *   GET  /healthz
 *   POST /api/siws/challenge  { installationId }            -> issued SIWS challenge
 *   POST /api/siws/verify     { requestId, installationId,  -> Ed25519 verification result
 *                              payload, signedMessage, signature }
 *
 * Every verification attempt writes one log line:
 *   [siws] VERIFIED   requestId=... installation=... address=... ts=...
 *   [siws] REJECTED   requestId=... reason=... ts=...
 */

import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { issueChallenge, verifySignInResult } from './siws.ts';

const PORT = Number(process.env.GUARD_PORT ?? 8787);
const LOG_FILE = process.env.GUARD_LOG_FILE ?? new URL('../guard.log', import.meta.url).pathname;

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

const server = createServer(async (req, res) => {
  const url = req.url ?? '/';

  try {
    if (req.method === 'GET' && url === '/healthz') {
      sendJson(res, 200, { ok: true, service: 'guard', day: 1 });
      return;
    }

    if (req.method === 'POST' && url === '/api/siws/challenge') {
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
      sendJson(res, result.ok ? 200 : 401, { ok: result.ok, reason: result.reason, address: result.address });
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (error) {
    console.error('[guard] error:', error instanceof Error ? error.message : error);
    sendJson(res, 500, { error: 'internal error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[guard] listening on http://127.0.0.1:${PORT} (log file: ${LOG_FILE})`);
});