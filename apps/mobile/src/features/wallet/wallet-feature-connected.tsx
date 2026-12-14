import Ionicons from '@expo/vector-icons/Ionicons'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'
import { Link } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import type { GuardResult } from '@/features/guard/wallet-feature-guard-gate'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { WalletFeatureBalance } from '@/features/wallet/wallet-feature-balance'

export function WalletFeatureConnected({
  account,
  wallet,
  guardResult,
}: {
  account: Account
  wallet: ReturnType<typeof useMobileWallet>
  guardResult?: GuardResult | null
}) {
  const { tintColor } = useTheme()

  return (
    <View className="gap-6">
      {guardResult?.ok ? (
        <View className="rounded-md border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950">
          <Text className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            Dijaga — SIWS terverifikasi · watcher terdaftar
          </Text>
          <Text className="text-xs text-emerald-700 dark:text-emerald-400">
            sign = tanda tangan pesan (SIWS), bukan transaksi
          </Text>
          <Text className="text-xs text-emerald-700 dark:text-emerald-400">
            {guardResult.pushTokenRegistered
              ? 'Push FCM aktif — token terdaftar di backend'
              : 'Push belum aktif' + (guardResult.pushError ? ': ' + guardResult.pushError : '')}
          </Text>
        </View>
      ) : null}
      <WalletFeatureAccount account={account} disconnect={wallet.disconnect} />
      <WalletFeatureBalance account={account} />
      <Link asChild href="./activity">
        <Button variant="outline">
          <View className="flex-row items-center justify-center gap-2">
            <Ionicons color={tintColor} name="time-outline" size={18} />
            <Button.Label>Activity</Button.Label>
          </View>
        </Button>
      </Link>
    </View>
  )
}
