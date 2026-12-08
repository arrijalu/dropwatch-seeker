import { Platform } from 'react-native';

/**
 * FCM device token capture (plan B: expo-notifications is used ONLY to obtain
 * the FCM registration token via getDevicePushTokenAsync() — never the Expo
 * push token, never the Expo push service).
 *
 * Day-1 state: prepared but OFF. ENABLE_PUSH stays false until the Firebase
 * project exists (named blocker: owner Google account) and the app is rebuilt
 * with google-services.json. The arrivals channel plugin
 * (plugins/with-arrivals-channel.js) is registered at the same time.
 */
export const ENABLE_PUSH = process.env.EXPO_PUBLIC_ENABLE_PUSH === 'true';

export type FcmTokenResult = {
  token: string | null;
  error: string | null;
};

export async function captureFcmDeviceToken(): Promise<FcmTokenResult> {
  if (!ENABLE_PUSH) {
    return { token: null, error: 'push disabled (ENABLE_PUSH=false)' };
  }
  if (Platform.OS !== 'android') {
    return { token: null, error: 'FCM path is Android-only in this plan' };
  }

  try {
    // expo-notifications is installed with the Firebase step (9 Des); the
    // indirection keeps this module compilable before then (no static
    // resolution of a not-yet-installed package).
    const moduleName = 'expo-notifications';
    const Notifications = await import(moduleName);
    const token = await Notifications.getDevicePushTokenAsync();

    if (token.type !== 'fcm') {
      return { token: null, error: `expected an FCM token, got ${token.type}` };
    }
    return { token: token.data, error: null };
  } catch (caughtError) {
    return { token: null, error: caughtError instanceof Error ? caughtError.message : String(caughtError) };
  }
}