import { getBase64Encoder } from '@solana/kit';
import type { SignInPayload } from '@wallet-ui/react-native-kit';
import { useMobileWallet } from '@wallet-ui/react-native-kit';
import { Button } from 'heroui-native/button';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { fetchSiwsChallenge, postSiwsVerify } from '@/features/guard/data-access/guard-api';
import { getInstallationId } from '@/features/guard/installation-session';

export type GuardResult = {
  ok: boolean;
  reason: string;
  address?: string;
};

/**
 * Day-1 gate: the single button that runs the real SIWS flow.
 *
 * 1. MWA association (connect) when no wallet session exists yet.
 * 2. Fetch a challenge from the guard backend (domain, HTTPS URI, statement,
 *    16-byte nonce, 5-minute expiry, bound to this installation session).
 * 3. One MWA `authorize`/signIn call with `sign_in_payload`, chain solana:mainnet.
 * 4. Post the exact signed message bytes + signature back; the backend verifies
 *    Ed25519 and consumes the nonce once.
 *
 * sign = tanda tangan pesan (SIWS), bukan transaksi
 */
export function WalletFeatureGuardGate({ onVerified }: { onVerified: (result: GuardResult) => void }) {
  const wallet = useMobileWallet();
  const { account, connect, signIn } = wallet;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        signedMessage: getBase64Encoder().encode(result.signedMessage),
        signature: getBase64Encoder().encode(result.signature),
      });

      if (verification.ok) {
        onVerified(verification);
      } else {
        setError(`SIWS ditolak backend: ${verification.reason}`);
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : String(caughtError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-4">
      <Button isLoading={busy} onPress={() => void runGuardActivation()} size="lg">
        Sambungkan &amp; aktifkan penjagaan
      </Button>
      {error ? (
        <Text className="text-sm text-red-600 dark:text-red-400" selectable>
          {error}
        </Text>
      ) : (
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">
          sign = tanda tangan pesan (SIWS), bukan transaksi
        </Text>
      )}
    </View>
  );
}