import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TestOutcomes } from '@/components/test-outcomes';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spacing } from '@/constants/theme';
import { errorMessage, useTrip, useTripState } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';
import { supabase } from '@/lib/supabase';

// Internal field-test tools stay hidden unless explicitly enabled with EXPO_PUBLIC_SHOW_FIELD_TESTS=1.
const showFieldTests = process.env.EXPO_PUBLIC_SHOW_FIELD_TESTS === '1';

const labels = {
  member_joined: 'Friends joined',
  idea_added: 'Ideas added',
  poll_created: 'Polls created',
  vote_cast: 'Votes cast',
  stop_scheduled: 'Stops scheduled',
  member_removed: 'Members removed',
  idea_removed: 'Ideas removed',
  stop_removed: 'Stops removed',
  reminder_sent: 'Reminders sent',
} as const;
type EventType = keyof typeof labels;
type Activity = {
  counts: Record<EventType, number>;
  recent: { id: string; event_type: string; subject: string | null; occurred_at: string }[];
  tracking_started_at: string;
};

// Each row is labelled by what happened, and names the idea, poll, or stop when the database recorded one.
const rowLabels: Record<EventType, string> = {
  member_joined: 'Member joined',
  idea_added: 'Idea added',
  poll_created: 'Poll created',
  vote_cast: 'Vote cast',
  stop_scheduled: 'Stop scheduled',
  member_removed: 'Member removed',
  idea_removed: 'Idea removed',
  stop_removed: 'Stop removed',
  reminder_sent: 'Reminder sent',
};

function eventLabel(type: string) {
  return rowLabels[type as EventType] ?? type.replace(/_/g, ' ');
}

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
}

function exportCsv(activity: Activity) {
  const rows = [
    ['record_type', 'event_type', 'event_id', 'timestamp_utc', 'count', 'subject'],
    ['tracking_started', '', '', new Date(activity.tracking_started_at).toISOString(), '', ''],
    ...(Object.keys(labels) as EventType[]).map((type) => [
      'total', type, '', '', String(activity.counts[type] ?? 0), '',
    ]),
    ...activity.recent.map((event) => [
      'event', event.event_type, event.id, new Date(event.occurred_at).toISOString(), '', event.subject ?? '',
    ]),
  ];
  const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'travelwise-activity.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OperationsScreen() {
  const { status } = useTripState();
  if (status === 'ready') return <TripOperations />;

  const signedOut = status === 'signed-out';
  const loading = status === 'loading';
  return (
    <View style={styles.container}>
      <Card style={[styles.content, styles.state]}>
        <ThemedText type="heading" accessibilityRole="header">Operations dashboard</ThemedText>
        <ThemedText themeColor="textSecondary">
          {loading
            ? 'Loading your trip…'
            : signedOut
              ? 'Sign in as a trip organizer to view activity.'
              : 'Open a trip you organize to review activity.'}
        </ThemedText>
        {!loading && (
          <Button
            label={signedOut ? 'Sign In' : 'Open TravelWise'}
            onPress={() => router.navigate(signedOut ? '/sign-in' : '/')}
          />
        )}
      </Card>
    </View>
  );
}

function TripOperations() {
  const theme = useTheme();
  const { trip, isOrganizer } = useTrip();
  const [result, setResult] = useState<{
    tripId: string;
    revision: number;
    activity?: Activity;
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  const currentResult = result?.tripId === trip.id ? result : undefined;
  const activity = currentResult?.activity;
  const loading = isOrganizer && currentResult?.revision !== revision;
  const error = loading ? undefined : currentResult?.error;
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!isOrganizer || Platform.OS !== 'web') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 15_000);
    return () => clearInterval(timer);
  }, [isOrganizer, refresh]);

  useEffect(() => {
    if (!isOrganizer) return;
    let cancelled = false;
    const request = { tripId: trip.id, revision };
    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc('get_trip_activity', { p_trip_id: trip.id });
        if (cancelled) return;
        if (rpcError) throw new Error(rpcError.message);
        if (!data) throw new Error('Activity data was unavailable. Please try again.');
        setResult({ ...request, activity: data as Activity });
      } catch (cause) {
        if (!cancelled) {
          setResult((previous) => ({
            ...request,
            activity: previous?.tripId === trip.id ? previous.activity : undefined,
            error: errorMessage(cause),
          }));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [trip.id, isOrganizer, revision]);

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.container}>
      <View style={styles.content}>
        <View style={styles.topBar}>
          <Button label="← Trip overview" variant="outline" onPress={() => router.navigate('/')} />
          {isOrganizer && <Button label={loading ? 'Refreshing…' : 'Refresh'} variant="soft" disabled={loading} onPress={refresh} />}
        </View>
        <View style={styles.heading}>
          <ThemedText type="caption" themeColor="primary">ORGANIZER TOOLS</ThemedText>
          <ThemedText type="display" accessibilityRole="header">Operations dashboard</ThemedText>
          <ThemedText themeColor="textSecondary">{trip.name} · Activity overview</ThemedText>
        </View>
        {!isOrganizer ? (
          <Card><ThemedText type="smallBold">Organizer access required</ThemedText><ThemedText themeColor="textSecondary">Only this trip’s organizer can view activity.</ThemedText></Card>
        ) : loading && !activity ? (
          <Card style={styles.state}><ActivityIndicator color={theme.primary} /><ThemedText>Loading activity…</ThemedText></Card>
        ) : <>
          {error && (
            <Card style={styles.state}><ThemedText type="smallBold">Couldn’t refresh activity</ThemedText><ThemedText themeColor="textSecondary">{error}</ThemedText><Button label="Try again" onPress={refresh} /></Card>
          )}
          {activity && (
          <>
            <View style={styles.sectionHeader}>
              <View style={styles.flex}><ThemedText type="heading" accessibilityRole="header">Activity counts</ThemedText><ThemedText type="caption" themeColor="textSecondary">Since {dateLabel(activity.tracking_started_at)}</ThemedText></View>
              {Platform.OS === 'web' && <Button label="Export CSV" variant="outline" onPress={() => exportCsv(activity)} />}
            </View>
            <View style={styles.metrics}>
              {(Object.keys(labels) as EventType[]).map((key) => (
                <Card key={key} style={styles.metric}><ThemedText type="caption" themeColor="textSecondary">{labels[key]}</ThemedText><ThemedText type="display">{activity.counts[key] ?? 0}</ThemedText></Card>
              ))}
            </View>
            <ThemedText type="heading" accessibilityRole="header">Trip activity</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">Recent changes to this trip, visible to organizers.</ThemedText>
            <Card style={styles.events}>
              {activity.recent.length === 0 ? <ThemedText themeColor="textSecondary">No activity recorded yet. New trip actions will appear here.</ThemedText> : activity.recent.map((event) => (
                <View key={event.id} style={[styles.event, { borderBottomColor: theme.border }]}>
                  <ThemedText type="smallBold">{event.subject ? `${eventLabel(event.event_type)}: ${event.subject}` : eventLabel(event.event_type)}</ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary">{dateLabel(event.occurred_at)}</ThemedText>
                </View>
              ))}
            </Card>
          </>
          )}
        </>}
        {isOrganizer && showFieldTests && <TestOutcomes key={trip.id} tripId={trip.id} />}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.three, paddingTop: Spacing.four, alignItems: 'center' },
  content: { width: '100%', maxWidth: 1000, gap: Spacing.three },
  topBar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: Spacing.two },
  heading: { gap: Spacing.one, paddingVertical: Spacing.two },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  metric: { flexGrow: 1, flexBasis: 160, gap: Spacing.one },
  events: { gap: Spacing.one },
  event: { gap: Spacing.one, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  state: { gap: Spacing.two, alignItems: 'flex-start' },
});
