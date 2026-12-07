import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { TripLimitNotice } from '@/components/trip-limit-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage, useTripState } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';
import { fetchPlanStatus, listMyTrips, type PlanStatus } from '@/lib/trip-api';

type TripSummary = { id: string; name: string };

/** Every trip the signed-in user belongs to. Tapping one makes it the active trip. */
export default function TripsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { data, switchTrip } = useTripState();
  const currentId = data?.trip.id;
  const [trips, setTrips] = useState<TripSummary[]>();
  const [plan, setPlan] = useState<PlanStatus>();
  const [error, setError] = useState<string>();
  const [switchingId, setSwitchingId] = useState<string>();

  useEffect(() => {
    let active = true;
    listMyTrips()
      .then((rows) => {
        if (active) setTrips(rows);
      })
      .catch((caught) => {
        if (active) setError(errorMessage(caught));
      });
    // The plan decides whether the upgrade prompt shows. Without it, the create form still enforces the limit.
    fetchPlanStatus()
      .then((status) => {
        if (active) setPlan(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const atTripLimit = !!plan && !plan.isPremium && plan.organizedTrips >= plan.freeTripLimit;

  const open = async (id: string) => {
    if (switchingId) return;
    setSwitchingId(id);
    setError(undefined);
    try {
      await switchTrip(id);
      router.replace('/');
    } catch (caught) {
      setError(errorMessage(caught));
      setSwitchingId(undefined);
    }
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const actions = (
    <View style={styles.actions}>
      <Button label="Create a trip" icon="addPlace" onPress={() => router.push('/new-trip')} />
      <Button label="Join a trip" icon="invite" variant="outline" onPress={() => router.push('/join')} />
      <Button label="Your plan" variant="soft" onPress={() => router.push('/plan')} />
    </View>
  );

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: theme.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + Spacing.four, paddingBottom: insets.bottom + Spacing.four },
      ]}>
      <View style={styles.inner}>
        <View style={styles.headerRow}>
          <ThemedText type="heading" accessibilityRole="header" style={styles.flex}>
            My trips
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={goBack}
            hitSlop={8}
            style={({ pressed }) => [styles.minTarget, pressed && styles.pressed]}>
            <ThemedText type="caption" themeColor="primary" style={styles.bold}>
              Back
            </ThemedText>
          </Pressable>
        </View>

        {actions}

        {atTripLimit && <TripLimitNotice />}

        {error && (
          <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        )}

        {!trips && !error && <ActivityIndicator color={theme.primary} />}

        {trips?.length === 0 && (
          <Card>
            <ThemedText type="smallBold">You are not in any trips yet.</ThemedText>
          </Card>
        )}

        {trips?.map((trip) => {
          const active = trip.id === currentId;
          const busy = switchingId === trip.id;
          return (
            <Pressable
              key={trip.id}
              accessibilityRole="button"
              accessibilityLabel={`${trip.name}${active ? ', current trip' : ''}`}
              accessibilityState={{ selected: active, disabled: !!switchingId }}
              disabled={!!switchingId}
              onPress={() => open(trip.id)}
              hitSlop={4}
              style={({ pressed }) => pressed && styles.pressed}>
              <Card style={[styles.row, active && { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold" numberOfLines={1} style={styles.flex}>
                  {trip.name}
                </ThemedText>
                {busy ? (
                  <ActivityIndicator color={theme.primary} />
                ) : active ? (
                  <Badge label="Current" tone="primary" />
                ) : (
                  <Icon name="chevronRight" size={13} color={theme.textSecondary} />
                )}
              </Card>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 420,
    gap: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  actions: {
    gap: Spacing.two,
  },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.small,
  },
  flex: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
  minTarget: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
