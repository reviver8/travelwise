import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import type { ItineraryDay, Trip } from '@/data/trip';
import { errorMessage } from '@/context/trip-context';
import { buildItineraryIcs, calendarStops, icsFileName } from '@/lib/calendar-export';
import { fetchPlanStatus } from '@/lib/trip-api';
import { showError } from '@/lib/alert';

/**
 * Organizer-only control that exports confirmed stops as an .ics file. Premium only.
 * The plan check runs in the app, so it is a product gate, not a security boundary.
 */
export function CalendarExportButton({ trip, itinerary }: { trip: Trip; itinerary: ItineraryDay[] }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'upgrade' | 'empty' | 'done'>();
  const [error, setError] = useState<string>();

  const exportCalendar = async () => {
    if (busy) return;
    setError(undefined);
    setNotice(undefined);
    if (calendarStops(itinerary).length === 0) {
      setNotice('empty');
      return;
    }
    setBusy(true);
    try {
      const plan = await fetchPlanStatus();
      if (!plan.isPremium) {
        setNotice('upgrade');
        return;
      }
      const ics = buildItineraryIcs(trip, itinerary);
      const name = icsFileName(trip);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        // Plain-text share. A real .ics file needs a file-sharing module, which is not installed yet.
        await Share.share({ title: name, message: ics });
      }
      setNotice('done');
    } catch (cause) {
      setError(errorMessage(cause));
      showError('Unable to export calendar', errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Button
        label={busy ? 'Preparing…' : 'Add to calendar'}
        icon="openExternal"
        variant="outline"
        size="small"
        disabled={busy}
        onPress={exportCalendar}
      />
      {notice === 'upgrade' && (
        <Card style={styles.card}>
          <ThemedText type="smallBold">Calendar export is a Premium feature</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            Upgrade in Your plan to export this itinerary. Billing isn’t connected yet, so the switch is
            simulated and takes effect right away.
          </ThemedText>
          <Button label="See Premium" size="small" variant="outline" onPress={() => router.push('/plan')} />
        </Card>
      )}
      {notice === 'empty' && (
        <ThemedText type="caption" themeColor="textSecondary">
          No confirmed stops to export yet.
        </ThemedText>
      )}
      {notice === 'done' && (
        <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
          Calendar file ready.
        </ThemedText>
      )}
      {!!error && (
        <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two, alignSelf: 'flex-start' },
  card: { gap: Spacing.two },
});
