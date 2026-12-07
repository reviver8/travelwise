import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';

/** Upgrade prompt for a free plan that already organizes its one trip. */
export function TripLimitNotice() {
  return (
    <Card style={styles.card}>
      <ThemedText type="smallBold">The free plan includes one trip you organize</ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">
        You already organize a trip. Upgrade to Premium to create more. Your existing trips stay
        as they are.
      </ThemedText>
      <Button label="See Premium" onPress={() => router.push('/plan')} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.two },
});
