import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Web only: shows a slim banner while the browser is offline and calls `onReconnect` when it returns. */
const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';

function subscribe(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}
const noopSubscribe = () => () => {};
const getOnline = () => navigator.onLine !== false;

export function OfflineBanner({ onReconnect }: { onReconnect?: () => void }) {
  const theme = useTheme();
  const online = useSyncExternalStore(isWeb ? subscribe : noopSubscribe, isWeb ? getOnline : () => true, () => true);
  const wasOffline = useRef(false);

  // Remember that we dropped offline; once back online, refresh once.
  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
    } else if (wasOffline.current) {
      wasOffline.current = false;
      onReconnect?.();
    }
  }, [online, onReconnect]);

  if (Platform.OS !== 'web' || online) return null;
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
      <ThemedText type="caption" style={styles.text}>
        You&apos;re offline. Changes can&apos;t be saved until you reconnect.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { fontWeight: 600, textAlign: 'center' },
});
