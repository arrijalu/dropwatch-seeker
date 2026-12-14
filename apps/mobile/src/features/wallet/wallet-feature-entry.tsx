import { useMobileWallet } from '@wallet-ui/react-native-kit';
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page';
import { WalletFeatureConnected } from '@/features/wallet/wallet-feature-connected';
import { WalletFeatureGuardGate, type GuardResult } from '@/features/guard/wallet-feature-guard-gate';
import { useState } from 'react';

export function WalletFeatureEntry() {
  const wallet = useMobileWallet();
  const { account } = wallet;
  const [guardResult, setGuardResult] = useState<GuardResult | null>(null);

  return (
    <ShellUiPage>
      {account && guardResult?.ok && guardResult?.watcherRegistered ? (
        <WalletFeatureConnected account={account} wallet={wallet} guardResult={guardResult} />
      ) : (
        <WalletFeatureGuardGate onVerified={setGuardResult} />
      )}
    </ShellUiPage>
  );
}