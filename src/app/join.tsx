import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AccountForm } from '@/components/account-form';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { errorMessage, useTripState } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';

export default function JoinTripScreen() {
  const theme = useTheme();
  const { code } = useLocalSearchParams<{ code?: string | string[] }>();
  const { session, loading } = useAuth();
  const { joinTrip, status } = useTripState();
  const inviteCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
  const valid = /^[A-Z0-9]{8}$/.test(inviteCode);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string>();

  if (joined && status === 'ready') return <Redirect href="/" />;
  if (valid && !loading && !session) {
    return <AccountForm description="Sign in or create an account to accept your trip invitation." />;
  }

  const openTravelWise = () => {
    if (!session) router.replace('/sign-in');
    else if (status === 'ready') router.replace('/');
    else router.replace('/welcome');
  };

  const join = async () => {
    if (!valid || joining || !session) return;
    setJoining(true);
    setError(undefined);
    try {
      await joinTrip(inviteCode);
      setJoined(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setJoining(false);
    }
  };

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      <Card style={styles.card}>
        {loading ? (
          <ActivityIndicator color={theme.primary} />
        ) : (
          <>
            <ThemedText type="heading" accessibilityRole="header">Trip invitation</ThemedText>
            <ThemedText themeColor="textSecondary">
              {valid ? 'Join this trip to see its ideas, decisions, and itinerary.'
                : 'This invite link is incomplete. Ask the group to share it again.'}
            </ThemedText>
            {error && (
              <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}
            {valid && (
              <Button label={joining ? 'Joining…' : 'Join Trip'} disabled={joining} onPress={join} />
            )}
            <Button label="Open TravelWise" variant="outline" disabled={joining} onPress={openTravelWise} />
          </>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.three },
  card: { width: '100%', maxWidth: 420, gap: Spacing.three },
});
