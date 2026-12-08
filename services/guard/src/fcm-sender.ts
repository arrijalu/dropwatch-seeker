/**
 * FCM HTTP v1 direct sender for the `arrivals` channel (plan B, one push path).
 *
 * Ready-but-unwired on Day 1: creating the Firebase project requires the owner's
 * Google account. This module reads the service-account JSON path from env:
 *
 *   FCM_SERVICE_ACCOUNT_FILE=/path/to/service-account.json
 *   FCM_PROJECT_ID=<firebase project id>        (optional; falls back to the service account's project_id)
 *
 * Scopes: https://www.googleapis.com/auth/firebase.messaging
 * Endpoint: POST https://fcm.googleapis.com/v1/projects/{projectId}/messages:send
 * Payload per plan: message.token, message.notification.title/body,
 * message.data.arrivalId (string), android.priority HIGH, android.ttl 900s,
 * android.notification.channel_id=arrivals, visibility PRIVATE, tag=arrivalId.
 */

import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

type ServiceAccount = {
  client_email: string;
  private_key: string;
  project_id?: string;
};

function loadServiceAccount(): ServiceAccount {
  const file = process.env.FCM_SERVICE_ACCOUNT_FILE;
  if (!file) {
    throw new Error(
      'FCM_SERVICE_ACCOUNT_FILE is not set. Firebase project creation needs the owner Google account (Day-1 named blocker).',
    );
  }
  const raw = JSON.parse(readFileSync(file, 'utf8')) as ServiceAccount;
  if (!raw.client_email || !raw.private_key) {
    throw new Error('service account file missing client_email/private_key');
  }
  return raw;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

async function getAccessToken(account: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: FCM_SCOPE,
      aud: TOKEN_ENDPOINT,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signingInput = `${header}.${claimSet}`;
  const signature = createSign('sha256').update(signingInput).sign(account.private_key);
  const assertion = `${signingInput}.${base64url(signature)}`;

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!response.ok) {
    throw new Error(`oauth token endpoint responded ${response.status}: ${await response.text()}`);
  }
  const json = (await response.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error('oauth token endpoint returned no access_token');
  }
  return json.access_token;
}

export type ArrivalNotification = {
  token: string; // FCM registration token (getDevicePushTokenAsync)
  title: string;
  body: string;
  arrivalId: string;
};

export async function sendArrivalNotification(notification: ArrivalNotification): Promise<unknown> {
  const account = loadServiceAccount();
  const projectId = process.env.FCM_PROJECT_ID ?? account.project_id;
  if (!projectId) {
    throw new Error('FCM_PROJECT_ID not set and service account has no project_id');
  }
  const accessToken = await getAccessToken(account);

  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token: notification.token,
        notification: {
          title: notification.title,
          body: notification.body,
        },
        data: {
          arrivalId: String(notification.arrivalId),
        },
        android: {
          priority: 'HIGH',
          ttl: '900s',
          notification: {
            channel_id: 'arrivals',
            visibility: 'PRIVATE',
            tag: notification.arrivalId,
          },
        },
      },
    }),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`FCM send failed ${response.status}: ${text}`);
  }
  return JSON.parse(text);
}