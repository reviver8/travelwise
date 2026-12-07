import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { CalendarExportButton } from '@/components/calendar-export-button';
import { CATEGORY_ICON, Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { START_TIMES, TIME_SLOTS, TimeDropdown } from '@/components/time-dropdown';
import { Avatar, AvatarStack } from '@/components/ui/avatar';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage, useTrip } from '@/context/trip-context';
import {
  formatTime,
  getPollStats,
  isPollOpen,
  summarizeDay,
  type ItineraryDay,
  type ItineraryItem,
  type ItineraryStatus,
} from '@/data/trip';
import { showError } from '@/lib/alert';
import { useTheme } from '@/hooks/use-theme';

const pad = (value: number) => String(value).padStart(2, '0');

/** Device-local date as an ISO string, e.g. "2027-05-14". */
function localIsoDate(now: Date) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Trip day number (1-based) for today's device date, or undefined when outside the trip. */
function todayDayNumber(startDate: string, endDate: string, now: Date) {
  const today = localIsoDate(now);
  if (today < startDate || today > endDate) return undefined;
  const toUtc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.round((toUtc(today) - toUtc(startDate)) / 86400000) + 1;
}

/** Adds minutes to an "HH:MM" time. Returns undefined when the result passes 23:59. */
function shiftTime(time: string, minutes: number) {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes;
  if (total > 23 * 60 + 59) return undefined;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

const STATUS: Record<ItineraryStatus, { label: string; tone: BadgeTone; icon: 'check' | 'vote' | 'clock' }> = {
  confirmed: { label: 'Confirmed', tone: 'primary', icon: 'check' },
  pending: { label: 'Pending Vote', tone: 'warning', icon: 'vote' },
  optional: { label: 'Optional', tone: 'neutral', icon: 'clock' },
};

export default function ItineraryScreen() {
  const theme = useTheme();
  const { itinerary, trip, isOrganizer } = useTrip();
  const params = useLocalSearchParams<{ day?: string }>();
  const requestedDay = Number(params.day);
  const now = new Date();
  const todayNumber = todayDayNumber(trip.startDate, trip.endDate, now);
  const todayDay = itinerary.some((entry) => entry.day === todayNumber) ? todayNumber : undefined;
  // Open on the requested day, else today when inside the trip, else the first day with plans.
  const dayNumber = itinerary.some((entry) => entry.day === requestedDay)
    ? requestedDay
    : todayDay ?? itinerary.find((entry) => entry.items.length > 0)?.day ?? 1;
  const day = itinerary.find((entry) => entry.day === dayNumber) ?? itinerary[0];

  return (
    <Screen title="Itinerary">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.dayScroll}
        contentContainerStyle={styles.days}>
        {itinerary.map((entry) => {
          const selected = entry.day === day.day;
          return (
            <Pressable
              key={entry.day}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => router.setParams({ day: String(entry.day) })}
              style={[
                styles.dayChip,
                { backgroundColor: selected ? theme.primary : theme.backgroundElement },
              ]}>
              <ThemedText
                type="caption"
                style={[styles.bold, { color: selected ? theme.onPrimary : theme.text }]}>
                Day {entry.day}
                {entry.day === todayDay ? ' · Today' : ''}
              </ThemedText>
              <ThemedText
                type="caption"
                style={{ color: selected ? theme.onPrimary : theme.textSecondary }}>
                {entry.date}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>

      {isOrganizer && <CalendarExportButton trip={trip} itinerary={itinerary} />}

      {day.items.length === 0 ? <EmptyDay day={day} /> : <DayPlan day={day} isToday={day.day === todayDay} now={now} />}
    </Screen>
  );
}

function EmptyDay({ day }: { day: ItineraryDay }) {
  return (
    <Card style={styles.empty}>
      <ThemedText type="heading">
        Day {day.day} · {day.date}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary" style={styles.centered}>
        No stops scheduled for this day. Once the organizer schedules a poll winner, it appears here.
      </ThemedText>
      <Button
        label="Go to Polls"
        icon="vote"
        variant="outline"
        size="small"
        style={styles.touch}
        onPress={() => router.navigate('/decisions')}
      />
    </Card>
  );
}

function DayPlan({ day, isToday, now }: { day: ItineraryDay; isToday: boolean; now: Date }) {
  const theme = useTheme();
  const { members, polls, votesByPoll, memberById, ideas } = useTrip();
  const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const currentIndex = isToday ? day.items.findIndex((it) => it.startTime <= nowTime && nowTime < it.endTime) : -1;
  const nextIndex = isToday && currentIndex < 0 ? day.items.findIndex((it) => it.startTime > nowTime) : -1;

  return (
    <>
      <View style={styles.dayHeader}>
        <ThemedText type="display" style={styles.dayTitle}>
          Day {day.day}
          {day.title && day.title !== `Day ${day.day}` ? `: ${day.title}` : ` · ${day.date}`}
        </ThemedText>
        <AvatarStack members={members} size={26} max={3} />
      </View>
      <View style={styles.dayStats}>
        <Icon name="checkCircle" size={13} color={theme.primary} />
        <ThemedText type="mono" themeColor="textSecondary" style={styles.shrink}>
          {summarizeDay(day)}
        </ThemedText>
        <ThemedText type="mono" themeColor="textSecondary">
          •
        </ThemedText>
        <Icon name="group" size={13} color={theme.textSecondary} />
        <ThemedText type="mono" themeColor="textSecondary">
          {members.length} trip {members.length === 1 ? 'member' : 'members'}
        </ThemedText>
      </View>

      <View style={[styles.route, { backgroundColor: theme.backgroundElement }]}>
        <View style={styles.inline}>
          <Icon name="route" size={12} color={theme.textSecondary} />
          <ThemedText type="mono" themeColor="textSecondary">
            DAY {day.day} ROUTE PATH{day.routeKm ? ` • ${day.routeKm} km total` : ''}
          </ThemedText>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stops}>
          {day.items.map(({ id, stopLabel: stop }, index) => (
            <View key={id} style={styles.inline}>
              {index > 0 && <Icon name="arrowRight" size={10} color={theme.textSecondary} />}
              <View style={[styles.stop, { backgroundColor: theme.surface }]}>
                <View style={[styles.stopNumber, { backgroundColor: theme.primary }]}>
                  <ThemedText type="mono" style={{ color: theme.onPrimary }}>
                    {index + 1}
                  </ThemedText>
                </View>
                <ThemedText type="caption" style={styles.bold}>
                  {stop}
                </ThemedText>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>

      <View>
        {day.items.map((item, index) => (
          <TimelineItem
            key={item.id}
            item={item}
            dayItems={day.items}
            index={index}
            ended={isToday && item.endTime <= nowTime}
            marker={index === currentIndex ? 'Now' : index === nextIndex ? 'Next up' : undefined}
            isLast={index === day.items.length - 1}
            polls={polls}
            votesByPoll={votesByPoll}
            memberById={memberById}
            ideas={ideas}
          />
        ))}
      </View>
    </>
  );
}

function TimelineItem({
  item,
  dayItems,
  index,
  ended,
  marker,
  isLast,
  polls,
  votesByPoll,
  memberById,
  ideas,
}: {
  item: ItineraryItem;
  dayItems: ItineraryItem[];
  index: number;
  ended: boolean;
  marker?: string;
  isLast: boolean;
  polls: ReturnType<typeof useTrip>['polls'];
  votesByPoll: ReturnType<typeof useTrip>['votesByPoll'];
  memberById: ReturnType<typeof useTrip>['memberById'];
  ideas: ReturnType<typeof useTrip>['ideas'];
}) {
  const theme = useTheme();
  const { isOrganizer, removeItineraryStop, rescheduleItineraryStop, itinerary } = useTrip();
  const [shifting, setShifting] = useState(false);
  const [shiftError, setShiftError] = useState<string>();
  const [shiftDone, setShiftDone] = useState<string>();
  const shiftLater = async (minutes: number) => {
    if (shifting) return;
    setShiftError(undefined);
    setShiftDone(undefined);
    const dayNumber = itinerary.find((entry) => entry.items.some((stop) => stop.id === item.id))?.day;
    if (!dayNumber) return;
    const moves = dayItems.slice(index).map((stop) => ({
      id: stop.id,
      start: shiftTime(stop.startTime, minutes),
      end: shiftTime(stop.endTime, minutes),
    }));
    if (moves.some((move) => !move.start || !move.end)) {
      setShiftError('That would push a stop past midnight.');
      return;
    }
    setShifting(true);
    try {
      // Last stop first, so no step overlaps the next stop.
      for (const move of [...moves].reverse()) {
        await rescheduleItineraryStop(move.id, { day: dayNumber, start: move.start!, end: move.end! });
      }
      setShiftDone(`Moved ${moves.length} ${moves.length === 1 ? 'stop' : 'stops'} by ${minutes} minutes.`);
    } catch (cause) {
      setShiftError(errorMessage(cause));
    } finally {
      setShifting(false);
    }
  };
  const copyAddress = async () => {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(item.address);
      } else {
        await Share.share({ message: item.address });
      }
    } catch (error) {
      showError('Unable to copy address', errorMessage(error));
    }
  };
  const editorRef = useRef<{ scrollIntoView?: (options: object) => void } | null>(null);
  const startEditing = () => {
    setEditing(true);
    setTimeout(() => {
      const node = editorRef.current;
      if (Platform.OS === 'web') node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }, 50);
  };
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string>();
  const remove = async () => {
    if (removing) return;
    setRemoving(true);
    setRemoveError(undefined);
    try {
      await removeItineraryStop(item.id);
    } catch (cause) {
      setRemoveError(errorMessage(cause));
    } finally {
      setRemoving(false);
    }
  };
  const author = item.addedBy ? memberById(item.addedBy) : undefined;
  const noteAuthor = item.note ? memberById(item.note.by) : undefined;
  const relatedPoll = polls.find((poll) => poll.id === item.sourcePollId)
    ?? polls.find((poll) =>
      poll.options.some((option) => {
        const linkedIdeaTitle = option.ideaId
          ? ideas.find((idea) => idea.id === option.ideaId)?.title
          : undefined;
        return linkedIdeaTitle === item.title || option.title === item.title;
      })
    );
  const pending = item.status === 'pending';
  const pollIsLive = !!relatedPoll && !relatedPoll.resolvedAt;
  const showPendingStatus = pending && !!relatedPoll && isPollOpen(relatedPoll);
  const status = pending
    ? relatedPoll?.resolvedAt
      ? undefined
      : relatedPoll && !isPollOpen(relatedPoll)
        ? { label: 'Voting Closed', tone: 'neutral' as const, icon: 'clock' as const }
        : relatedPoll
          ? STATUS.pending
          : undefined
    : STATUS[item.status];
  const dotColor = showPendingStatus ? theme.warning : theme.primary;
  const directionsUrl = item.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address)}` : undefined;
  const walkingUrl = item.address
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.address)}&travelmode=walking`
    : undefined;
  const openWalking = async () => {
    if (!walkingUrl) return;
    try {
      await Linking.openURL(walkingUrl);
    } catch (error) {
      showError('Unable to open directions', errorMessage(error));
    }
  };
  const openDirections = async () => {
    if (!directionsUrl) return;
    try {
      await Linking.openURL(directionsUrl);
    } catch (error) {
      showError('Unable to open directions', errorMessage(error));
    }
  };

  return (
    <View style={styles.timelineRow}>
      <View style={styles.rail}>
        <View
          style={[
            styles.dot,
            { borderColor: item.status === 'optional' ? theme.textSecondary : dotColor },
            item.status !== 'optional' && { backgroundColor: dotColor },
          ]}
        />
        {!isLast && <View style={[styles.railLine, { backgroundColor: theme.border }]} />}
      </View>

      <View style={styles.timelineBody}>
        <Card
          style={[
            styles.itemCard,
            showPendingStatus && { borderLeftWidth: 3, borderLeftColor: theme.warning },
            ended && styles.ended,
          ]}>
          <View style={styles.rowBetween}>
            <ThemedText type="mono" themeColor={showPendingStatus ? 'warning' : 'textSecondary'}>
              {item.start} – {item.end}
            </ThemedText>
            <View style={styles.inline}>
              {!!marker && <Badge label={marker} tone="primary" />}
              {status && <Badge label={status.label} icon={status.icon} tone={status.tone} />}
            </View>
          </View>
          <ThemedText type="heading">{item.title}</ThemedText>
          <View style={styles.metaRow}>
            <Icon name={CATEGORY_ICON[item.category]} size={12} color={theme.textSecondary} />
            <ThemedText type="caption" themeColor="textSecondary" style={styles.flex}>
              {item.sourcePollId ? item.category : item.meta}
            </ThemedText>
          </View>

          {!!directionsUrl && (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Open directions to ${item.address}`}
              onPress={openDirections}
              style={styles.detailRow}>
                <Icon name="pin" size={13} color={theme.textSecondary} />
                <ThemedText type="caption" themeColor="textSecondary" style={styles.flex}>
                  {item.address}
                </ThemedText>
                <Icon name="openExternal" size={12} color={theme.primary} />
            </Pressable>
          )}
          {!!item.address && (
            <View style={styles.actionRow}>
              <Button label="Directions" icon="openExternal" size="small" variant="outline" style={styles.touch} onPress={openWalking} />
              <Button label="Copy address" size="small" variant="outline" style={styles.touch} onPress={copyAddress} />
            </View>
          )}
          {!!item.price && (
            <ThemedText type="caption" themeColor="primary">
              {item.price}
            </ThemedText>
          )}
          {author && (
            <ThemedText type="caption" themeColor="textSecondary">Added by {author.name}</ThemedText>
          )}

          {isOrganizer && item.status === 'confirmed' && !editing && !confirmRemove && (
            <View style={styles.actionRow}>
              <Button label="Edit schedule" size="small" variant="outline" style={styles.touch} onPress={startEditing} />
              <Button label="Remove stop" size="small" variant="secondary" style={styles.touch} onPress={() => setConfirmRemove(true)} />
            </View>
          )}
          {isOrganizer && !editing && !confirmRemove && (
            <View style={styles.editor}>
              <ThemedText type="smallBold">Running late</ThemedText>
              <View style={styles.actionRow}>
                <Button label="+15 min" size="small" variant="outline" style={styles.touch} disabled={shifting} onPress={() => shiftLater(15)} />
                <Button label="+30 min" size="small" variant="outline" style={styles.touch} disabled={shifting} onPress={() => shiftLater(30)} />
              </View>
              {!!shiftError && (
                <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">{shiftError}</ThemedText>
              )}
              {!!shiftDone && (
                <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">{shiftDone}</ThemedText>
              )}
            </View>
          )}
          {isOrganizer && confirmRemove && (
            <View style={[styles.editor, { borderColor: theme.border }]}>
              <ThemedText type="smallBold">Remove {item.title}?</ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {item.sourcePollId
                  ? 'The stop will be removed from the shared itinerary. The poll result will remain in Polls.'
                  : 'This removes the stop from the shared itinerary for everyone.'}
              </ThemedText>
              {!!removeError && (
                <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                  {removeError}
                </ThemedText>
              )}
              <View style={styles.actionRow}>
                <Button label={removing ? 'Removing…' : 'Confirm removal'} size="small" style={styles.touch} disabled={removing} onPress={remove} />
                <Button label="Keep stop" size="small" variant="outline" style={styles.touch} disabled={removing} onPress={() => setConfirmRemove(false)} />
              </View>
            </View>
          )}
          {isOrganizer && editing && (
            <View ref={(node) => { editorRef.current = node as unknown as { scrollIntoView?: (options: object) => void } | null; }}>
              <StopEditor item={item} onCancel={() => setEditing(false)} />
            </View>
          )}

          {pending && pollIsLive && relatedPoll && (
            <VotingStatus poll={relatedPoll} votes={votesByPoll[relatedPoll.id] ?? {}} />
          )}

          {item.note && noteAuthor && (
            <View style={[styles.note, { backgroundColor: theme.backgroundElement }]}>
              <Avatar member={noteAuthor} size={18} />
              <ThemedText type="caption" style={styles.noteText}>
                “{item.note.text}”
              </ThemedText>
              <ThemedText type="caption" style={[styles.bold, { color: noteAuthor.color }]}>
                {noteAuthor.name}
              </ThemedText>
            </View>
          )}
        </Card>

        {item.transitAfter && (
          <View style={[styles.transit, { backgroundColor: theme.backgroundElement }]}>
            <Icon name={item.transitAfter.mode} size={12} color={theme.info} />
            <ThemedText type="mono">{item.transitAfter.duration}</ThemedText>
            <ThemedText type="mono" themeColor="textSecondary" style={styles.shrink}>
              • {item.transitAfter.detail}
            </ThemedText>
          </View>
        )}
      </View>
    </View>
  );
}

function StopEditor({ item, onCancel }: { item: ItineraryItem; onCancel: () => void }) {
  const theme = useTheme();
  const { itinerary, rescheduleItineraryStop } = useTrip();
  const currentDay = itinerary.find((entry) => entry.items.some((stop) => stop.id === item.id))?.day ?? 1;
  const [day, setDay] = useState(currentDay);
  const [start, setStart] = useState(item.startTime);
  const [end, setEnd] = useState(item.endTime);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const valid = !!start && !!end && end > start;
  const conflict = valid && itinerary.find((entry) => entry.day === day)?.items.find(
    (stop) => stop.id !== item.id && stop.status === 'confirmed' && start < stop.endTime && stop.startTime < end
  );
  const withCurrent = (options: typeof TIME_SLOTS, value: string) =>
    options.some((option) => option.value === value) || !value
      ? options
      : [...options, { value, label: formatTime(value) }].sort((a, b) => a.value.localeCompare(b.value));
  const save = async () => {
    if (!valid || conflict || saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await rescheduleItineraryStop(item.id, { day, start, end });
      onCancel();
      router.setParams({ day: String(day) });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.editor, { borderColor: theme.border }]}>
      <ThemedText type="smallBold">Edit schedule</ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">Choose a day and time. Confirmed stops cannot overlap.</ThemedText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
        {itinerary.map((entry) => (
          <Pressable key={entry.day} accessibilityRole="button" accessibilityState={{ selected: day === entry.day, disabled: saving }} disabled={saving} onPress={() => setDay(entry.day)} style={[styles.editorDay, { backgroundColor: day === entry.day ? theme.primary : theme.backgroundElement }]}>
            <ThemedText type="caption" style={{ color: day === entry.day ? theme.onPrimary : theme.text }}>
              Day {entry.day} · {entry.date}
            </ThemedText>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.actions}>
        <TimeDropdown label="Start" value={start} options={withCurrent(START_TIMES, start)} disabled={saving} onChange={(value) => {
          setStart(value);
          // Keep the end valid: when the start moves past it, push the end to the next half hour after the start.
          if (value && end && end <= value) {
            const next = TIME_SLOTS.find((slot) => slot.value > value);
            if (next) setEnd(next.value);
          }
        }} />
        <TimeDropdown label="End" value={end} options={withCurrent(TIME_SLOTS.filter((slot) => !start || slot.value > start), end)} disabled={saving} onChange={setEnd} />
      </View>
      {!valid && <ThemedText type="caption" themeColor="warning">End time must be after start time.</ThemedText>}
      {valid && !conflict && (
        <ThemedText type="caption" themeColor="textSecondary">
          Moves to Day {day}, {formatTime(start)} to {formatTime(end)}.
        </ThemedText>
      )}
      {!!conflict && (
        <ThemedText type="caption" themeColor="warning">
          Overlaps {conflict.title} ({conflict.start} to {conflict.end}). Pick another time.
        </ThemedText>
      )}
      {!!error && <ThemedText type="caption" themeColor="warning">{error}</ThemedText>}
      <View style={styles.actionRow}>
        <Button label={saving ? 'Saving…' : 'Save schedule'} size="small" style={styles.touch} disabled={!valid || !!conflict || saving} onPress={save} />
        <Button label="Cancel" size="small" variant="outline" style={styles.touch} disabled={saving} onPress={onCancel} />
      </View>
    </View>
  );
}

/** Live poll summary shown on itinerary items that are still being voted on. */
function VotingStatus({
  poll: currentPoll,
  votes,
}: {
  poll: ReturnType<typeof useTrip>['polls'][number];
  votes: ReturnType<typeof useTrip>['votesByPoll'][string];
}) {
  const theme = useTheme();
  const { memberIds } = useTrip();
  const poll = getPollStats(currentPoll, votes, memberIds);

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Open the vote"
      onPress={() => router.navigate({ pathname: '/decisions', params: { pollId: currentPoll.id } })}
      style={({ pressed }) => [
        styles.voting,
        { backgroundColor: theme.warningSoft },
        pressed && styles.pressed,
      ]}>
      <Icon name="vote" size={16} color={theme.warning} />
      <View style={styles.flex}>
        <ThemedText type="caption" style={styles.bold}>
          {isPollOpen(currentPoll) ? 'Voting in Progress' : 'Voting Closed'}
        </ThemedText>
        <ThemedText type="mono" themeColor="textSecondary">
          {poll.voted} of {poll.total} group members voted · Leading option
        </ThemedText>
      </View>
      <View style={[styles.votedCount, { backgroundColor: theme.surface }]}>
        <ThemedText type="mono" themeColor="warning">
          {poll.voted} / {poll.total}
        </ThemedText>
        <ThemedText type="mono" themeColor="warning">
          Voted
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  editor: { gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.two, marginTop: Spacing.one },
  editorDay: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, borderRadius: Radius.pill },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center' },
  touch: { minHeight: 44 },
  ended: { opacity: 0.55 },
  flex: {
    flex: 1,
  },
  shrink: {
    flexShrink: 1,
  },
  bold: {
    fontWeight: 700,
  },
  pressed: {
    opacity: 0.7,
  },
  centered: {
    textAlign: 'center',
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  dayScroll: {
    marginHorizontal: -Spacing.three,
    flexGrow: 0,
  },
  days: {
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 44,
    borderRadius: Radius.pill,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.five,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
  },
  dayTitle: {
    flex: 1,
    fontSize: 22,
    lineHeight: 28,
  },
  dayStats: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one + 2,
    marginTop: -Spacing.two,
  },
  route: {
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderRadius: Radius.medium,
  },
  stops: {
    gap: Spacing.one + 2,
  },
  stop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingLeft: Spacing.one,
    paddingRight: 10,
    minHeight: 26,
    borderRadius: Radius.pill,
  },
  stopNumber: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  rail: {
    width: 14,
    alignItems: 'center',
    paddingTop: Spacing.three,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  railLine: {
    flex: 1,
    width: 2,
    marginTop: Spacing.one,
  },
  timelineBody: {
    flex: 1,
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  itemCard: {
    gap: Spacing.one + 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.one + 2,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.two,
    marginTop: Spacing.one,
    borderRadius: Radius.small,
  },
  noteText: {
    flex: 1,
    fontStyle: 'italic',
  },
  transit: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.one + 2,
    paddingHorizontal: 10,
    minHeight: 26,
    maxWidth: '100%',
    borderRadius: Radius.pill,
  },
  voting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    padding: Spacing.two,
    marginTop: Spacing.one,
    borderRadius: Radius.small,
  },
  votedCount: {
    alignItems: 'center',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radius.small - 2,
  },
});
