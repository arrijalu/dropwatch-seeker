/**
 * Send one real FCM test push to the most recently registered watcher token.
 * The token itself is never printed (masked prefix/suffix only).
 * Run: FCM_SERVICE_ACCOUNT_FILE=... node --experimental-strip-types scripts/send-test-push.ts
 */
import { readFileSync } from 'node:fs';
import { sendArrivalNotification } from '../src/fcm-sender.ts';

const watcherFile = new URL('../watchers.json', import.meta.url).pathname;
const watchers = JSON.parse(readFileSync(watcherFile, 'utf8')) as Array<{
  address: string;
  fcmToken?: string;
  pushTokenAt?: string;
}>;
const target = [...watchers].reverse().find((w) => w.fcmToken);
if (!target?.fcmToken) {
  console.error('no watcher with an FCM token registered');
  process.exit(1);
}
console.log(
  `target address=${target.address} token=${target.fcmToken.slice(0, 8)}...${target.fcmToken.slice(-4)} pushTokenAt=${target.pushTokenAt}`,
);
const result = await sendArrivalNotification({
  token: target.fcmToken,
  title: 'TEST DropWatch',
  body: 'Push uji dari backend DropWatch. Tap untuk detail replay berlabel.',
  arrivalId: `test-${Date.now()}`,
});
console.log('FCM response:', JSON.stringify(result));
