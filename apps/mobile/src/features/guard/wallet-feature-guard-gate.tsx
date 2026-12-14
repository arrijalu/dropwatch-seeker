import type { SignInPayload } from '@wallet-ui/react-native-kit';
import { useMobileWallet } from '@wallet-ui/react-native-kit';
import { Button } from 'heroui-native/button';
import { fromByteArray, toByteArray } from 'react-native-quick-base64';
import { useEffect, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { Text, View } from 'react-native';

import { fetchSiwsChallenge, postSiwsVerify, registerPushToken, registerWatcher } from '@/features/guard/data-access/guard-api';
import { captureFcmDeviceToken } from '@/features/push/push-token';
import { getInstallationId } from '@/features/guard/installation-session';
import { ReplayLocal } from '@/features/guard/replay-local';


/**
 * Normalise a sign-in result field to base64 for the backend.
 *
 * The MWA protocol returns `signed_message`/`signature` as base64 strings,
 * but the wallet-ui converter UTF-8-encodes those strings instead of
 * base64-decoding them, so the bytes we receive are the ASCII of the base64
 * text. Detect that case (pure base64 alphabet, decodes cleanly) and pass
 * the original base64 through; otherwise base64-encode the raw bytes.
 */
function signInFieldToBase64(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes).trim();
  if (/^[A-Za-z0-9+/=_-]+$/.test(text) && text.length % 4 === 0) {
    try {
      const decoded = toByteArray(text.replace(/-/g, '+').replace(/_/g, '/'));
      if (decoded.length > 0 && fromByteArray(decoded).replace(/=+$/, '') === text.replace(/=+$/, '')) {
        return text;
      }
    } catch {
      // fall through to raw encoding
    }
  }
  return fromByteArray(bytes);
}

export type GuardResult = {
  ok: boolean;
  reason: string;
  address?: string;
  watcherRegistered?: boolean;
  pushTokenRegistered?: boolean;
  pushError?: string | null;
};

/**
 * Guard gate: two honest paths from Home.
 *
 * 1. "Lihat replay lokal" — bundled fixture, no wallet/network/Firebase.
 * 2. "Mulai penjagaan dengan wallet" — the real SIWS flow:
 *    a. MWA association (connect) when no wallet session exists yet.
 *    b. Fetch a challenge from the guard backend (domain, HTTPS URI,
 *       statement, 16-byte nonce, 5-minute expiry, installation-bound).
 *    c. One MWA `authorize`/signIn call with `sign_in_payload`.
 *    d. Post the exact signed bytes + signature; backend verifies Ed25519
 *       and consumes the nonce once.
 *    e. Register the backend watcher with the verified session. Only then
 *       may the app show "Dijaga". A connected wallet or a verified
 *       signature without watcher registration is NOT "Dijaga".
 *
 * sign = tanda tangan pesan (SIWS mainnet), bukan transaksi
 */
export function WalletFeatureGuardGate({ onVerified }: { onVerified: (result: GuardResult) => void }) {
  const wallet = useMobileWallet();
  const { account, connect, signIn } = wallet;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showReplay, setShowReplay] = useState(false);
  const [pendingSessionToken, setPendingSessionToken] = useState<string | null>(null);

  // Push tap -> arrival detail. Until live CoinGecko detection is verified,
  // the detail shown is the labelled local replay fixture, never live data.
  useEffect(() => {
    let mounted = true;
    const openFromResponse = (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification.request.content.data as { arrivalId?: unknown } | undefined;
      if (mounted && data && typeof data.arrivalId === 'string') setShowReplay(true);
    };
    void Notifications.getLastNotificationResponseAsync().then(openFromResponse).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(openFromResponse);
    return () => { mounted = false; sub.remove(); };
  }, []);
  const [pendingVerification, setPendingVerification] = useState<GuardResult | null>(null);

  async function finishWatcherRegistration(sessionToken: string, verification: GuardResult) {
    const registration = await registerWatcher(sessionToken);
    if (registration.ok && registration.watcher?.registered) {
      // Push is best-effort on top of Dijaga: capture the FCM device token
      // and attach it to the watcher; failure is reported, never hidden.
      const push = await captureFcmDeviceToken();
      let pushTokenRegistered = false;
      let pushError = push.error;
      if (push.token) {
        try {
          const attached = await registerPushToken(sessionToken, push.token);
          pushTokenRegistered = attached.ok;
          pushError = attached.ok ? null : (attached.error ?? 'push-token registration failed');
        } catch (caughtError) {
          pushError = caughtError instanceof Error ? caughtError.message : String(caughtError);
        }
      }
      onVerified({ ...verification, watcherRegistered: true, pushTokenRegistered, pushError });
      return;
    }
    setPendingSessionToken(sessionToken);
    setPendingVerification(verification);
    setError('Terverifikasi · penjagaan belum aktif — pendaftaran watcher gagal, coba lagi.');
  }

  async function retryWatcherRegistration() {
    if (!pendingSessionToken || !pendingVerification) return;
    setBusy(true);
    setError(null);
    try {
      await finishWatcherRegistration(pendingSessionToken, pendingVerification);
    } catch (caughtError) {
      setError(
        `Terverifikasi · penjagaan belum aktif — ${caughtError instanceof Error ? caughtError.message : String(caughtError)}`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function runGuardActivation() {
    setBusy(true);
    setError(null);
    try {
      // 1. MWA association if needed.
      const currentAccount = account ?? (await connect());

      // 2. Challenge from the guard backend.
      const installationId = getInstallationId();
      const challenge = await fetchSiwsChallenge(installationId);

      // 3. One MWA authorize with the server-issued payload.
      const payload: SignInPayload = {
        address: currentAccount.address.toString(),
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
      const result = await signIn(payload);

      if (result.account.address !== currentAccount.address) {
        throw new Error('Signed-in account does not match the requested account.');
      }

      // 4. Backend verifies Ed25519 against the issued payload.
      const verification = await postSiwsVerify({
        requestId: challenge.requestId,
        installationId,
        payload: payload as unknown as Record<string, unknown>,
        signedMessage: signInFieldToBase64(result.signedMessage),
        signature: signInFieldToBase64(result.signature),
      });

      if (!verification.ok || !verification.sessionToken) {
        setError(`SIWS ditolak backend: ${verification.reason}`);
        return;
      }

      // 5. "Dijaga" only after the backend confirms watcher registration.
      await finishWatcherRegistration(verification.sessionToken, verification);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : String(caughtError));
    } finally {
      setBusy(false);
    }
  }

  if (showReplay) {
    return <ReplayLocal onBack={() => setShowReplay(false)} />;
  }

  return (
    <View className="gap-4">
      <Text className="text-sm text-neutral-500 dark:text-neutral-400">
        Belum dijaga{account ? ' · Wallet terhubung · belum terverifikasi' : ''}
      </Text>
      <Button isDisabled={busy} onPress={() => void runGuardActivation()} size="lg">
        Mulai penjagaan dengan wallet
      </Button>
      {pendingSessionToken ? (
        <Button isDisabled={busy} onPress={() => void retryWatcherRegistration()} size="lg" variant="outline">
          Coba daftarkan watcher lagi
        </Button>
      ) : null}
      <Button isDisabled={busy} onPress={() => setShowReplay(true)} size="lg" variant="outline">
        Lihat replay lokal
      </Button>
      {error ? (
        <Text className="text-sm text-red-600 dark:text-red-400" selectable>
          {error}
        </Text>
      ) : (
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">
          sign = tanda tangan pesan (SIWS mainnet), bukan transaksi
        </Text>
      )}
    </View>
  );
}
