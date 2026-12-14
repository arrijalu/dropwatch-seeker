import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * FCM device token capture (plan B: expo-notifications is used ONLY to obtain
 * the FCM registration token via getDevicePushTokenAsync() — never the Expo
 * push token, never the Expo push service).
 *
 * Active when the build sets EXPO_PUBLIC_ENABLE_PUSH=true and the app was
 * built with google-services.json (Firebase project drop-watch-ecc31).
 */
export const ENABLE_PUSH = process.env.EXPO_PUBLIC_ENABLE_PUSH === 'true';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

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
    const permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) {
      return { token: null, error: 'notification permission not granted' };
    }
    const token = await Notifications.getDevicePushTokenAsync();

    // SDK 58 types the Android device token as type 'android'; its data is
    // the FCM registration token string (older SDKs reported 'fcm').
    if ((token.type !== 'android' && token.type !== 'fcm') || typeof token.data !== 'string' || token.data.length < 20) {
      return { token: null, error: `expected an FCM token, got ${token.type}` };
    }
    return { token: token.data, error: null };
  } catch (caughtError) {
    return { token: null, error: caughtError instanceof Error ? caughtError.message : String(caughtError) };
  }
}
