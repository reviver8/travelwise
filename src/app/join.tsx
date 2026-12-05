import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { AccountForm } from '@/components/account-form';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { errorMessage, useTripState } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';
import { type InvitePreview, previewInvite } from '@/lib/trip-api';

// Invite codes whose account was just created here. Module scope so it survives the navigator
// remounting this screen when the session changes.
const accountCreatedFor = new Set<string>();

// Keyed by user and code so a stale result never shows for a different invite.
type PreviewState = { key: string } & (
  | { status: 'missing' }
  | { status: 'ready'; trip: InvitePreview }
);

/** Formats an ISO calendar date (YYYY-MM-DD) for display without timezone drift. */
function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function dateRange(trip: InvitePreview) {
  return trip.start_date === trip.end_date
    ? formatDate(trip.start_date)
    : `${formatDate(trip.start_date)} – ${formatDate(trip.end_date)}`;
}

function TripSummary({ trip }: { trip: InvitePreview }) {
  const memberLabel = `${trip.member_count} ${trip.member_count === 1 ? 'member' : 'members'}`;
  return (
    <View style={styles.summary}>
      {trip.organizer_name && (
        <ThemedText type="caption" themeColor="textSecondary">Invited by {trip.organizer_name}</ThemedText>
      )}
      <ThemedText type="subtitle" accessibilityRole="header">{trip.trip_name}</ThemedText>
      {!!trip.destination && <ThemedText themeColor="textSecondary">{trip.destination}</ThemedText>}
      <ThemedText themeColor="textSecondary">{dateRange(trip)}</ThemedText>
      <ThemedText themeColor="textSecondary">{memberLabel}</ThemedText>
    </View>
  );
}

export default function JoinTripScreen() {
  const theme = useTheme();
  const { code } = useLocalSearchParams<{ code?: string | string[] }>();
  const { session, loading } = useAuth();
  const { joinTrip, status } = useTripState();
  const inviteCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
  const valid = /^[A-Z0-9]{8}$/.test(inviteCode);
  const userId = session?.user.id;
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string>();
  const [typedCode, setTypedCode] = useState('');
  const [preview, setPreview] = useState<PreviewState>();
  const [, setAccountCreated] = useState(0);
  const previewKey = `${userId ?? ''}:${inviteCode}`;
  const ready = valid && !loading;
  const current = preview?.key === previewKey ? preview : undefined;

  // Runs before the early returns below so the hook order stays stable.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    previewInvite(inviteCode).then(
      (trip) => {
        if (!cancelled) setPreview({ key: previewKey, status: 'ready', trip });
      },
      () => {
        if (!cancelled) setPreview({ key: previewKey, status: 'missing' });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [ready, inviteCode, previewKey]);

  if (joined && status === 'ready') return <Redirect href="/" />;
  if (valid && !loading && !session && current?.status === 'ready') {
    return (
      <AccountForm
        initialMode="sign-up"
        header={
          <Card style={styles.summaryCard}>
            <TripSummary trip={current.trip} />
          </Card>
        }
        description="Sign in or create an account to accept your trip invitation."
        returnTo={`/join?code=${inviteCode}`}
        onSignedUp={() => {
          accountCreatedFor.add(inviteCode);
          setAccountCreated((count) => count + 1);
        }}
      />
    );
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

  const trip = current?.status === 'ready' ? current.trip : undefined;

  let body: ReactNode;
  if (!valid) {
    body = (
      <>
        <ThemedText themeColor="textSecondary">
          {code ? 'This invite link is incomplete. Ask the group to share it again.' : 'Enter the 8-character code the group shared with you.'}
        </ThemedText>
        {(
          <>
            <TextInput
              value={typedCode}
              onChangeText={setTypedCode}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={8}
              placeholder="Invite code"
              accessibilityLabel="Invite code"
              style={[styles.input, { color: theme.text, borderColor: theme.primary }]}
            />
            <Button
              label="Check code"
              variant="soft"
              disabled={typedCode.trim().length !== 8}
              onPress={() => router.setParams({ code: typedCode.trim().toUpperCase() })}
            />
          </>
        )}
      </>
    );
  } else if (current?.status === 'missing') {
    body = (
      <>
        <ThemedText themeColor="textSecondary">
          No trip matches this invite code. Ask the group to share it again.
        </ThemedText>
        {/* Clearing the code in the URL brings the code field back so another code can be tried. */}
        <Button
          label="Try another code"
          variant="soft"
          onPress={() => {
            setTypedCode('');
            router.setParams({ code: '' });
          }}
        />
      </>
    );
  } else if (!trip) {
    body = <ActivityIndicator color={theme.primary} />;
  } else {
    body = (
      <>
        <TripSummary trip={trip} />
        {trip.is_member ? (
          <>
            <ThemedText>You&apos;re already in this trip.</ThemedText>
            <Button label="Open trip" onPress={() => router.replace('/')} />
          </>
        ) : (
          <>
            {accountCreatedFor.has(inviteCode) && (
              <ThemedText>Your account is ready. Join {trip.trip_name} below.</ThemedText>
            )}
            <ThemedText themeColor="textSecondary">
              Join this trip to see its ideas, decisions, and itinerary.
            </ThemedText>
            {error && (
              <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}
            <Button label={joining ? 'Joining…' : 'Join Trip'} disabled={joining} onPress={join} />
          </>
        )}
      </>
    );
  }

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      <Card style={styles.card}>
        {loading ? (
          <ActivityIndicator color={theme.primary} />
        ) : (
          <>
            <ThemedText type="heading" accessibilityRole="header">Trip invitation</ThemedText>
            {body}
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
  summary: { gap: Spacing.one },
  summaryCard: { marginTop: Spacing.three },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, minHeight: 44, fontSize: 18, letterSpacing: 2 },
});
