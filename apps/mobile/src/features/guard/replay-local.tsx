import { Button } from 'heroui-native/button';
import { Text, View } from 'react-native';

import { REPLAY_FIXTURE } from '@/features/guard/replay-fixture';

/**
 * Local replay screen: reads only the bundled fixture. It never initialises
 * a wallet, the network, or Firebase, and it is labelled non-live at all
 * times so it cannot be mistaken for live data or a notification.
 */
export function ReplayLocal({ onBack }: { onBack: () => void }) {
  return (
    <View className="gap-4">
      <View className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950">
        <Text className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          {REPLAY_FIXTURE.label}
        </Text>
        <Text className="text-xs text-amber-700 dark:text-amber-400">{REPLAY_FIXTURE.provenance}</Text>
      </View>

      <Text className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
        {REPLAY_FIXTURE.headline}
      </Text>

      {REPLAY_FIXTURE.entries.map((entry) => (
        <View
          className="gap-1 rounded-md border border-neutral-300 p-3 dark:border-neutral-700"
          key={entry.scope}
        >
          <Text className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {entry.scope}: {entry.value}
          </Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-400">{entry.metric}</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-400">{entry.identity}</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-400">{entry.source}</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-400">{entry.snapshot}</Text>
        </View>
      ))}

      <Text className="text-sm text-neutral-700 dark:text-neutral-300">{REPLAY_FIXTURE.verdict}</Text>

      <Button onPress={onBack} size="lg" variant="outline">
        Kembali
      </Button>
    </View>
  );
}
