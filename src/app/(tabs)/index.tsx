import { router, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { CreateTripForm } from '@/components/create-trip-form';
import { Screen, SectionHeader } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Avatar, AvatarStack } from '@/components/ui/avatar';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { errorMessage, useTrip, useTripState } from '@/context/trip-context';
import {
  formatDay,
  formatTripDates,
  isPollOpen,
  summarizeDay,
  tripLength,
  type ItineraryDay,
  type Poll,
} from '@/data/trip';
import { useTheme } from '@/hooks/use-theme';
import { confirmAction, showError } from '@/lib/alert';
import { getInviteLink } from '@/lib/invite-link';
import { buildPlanText, shortTime } from '@/lib/plan-text';
import { removeTripMember } from '@/lib/trip-api';

// v2 is keyed by user and trip. The v1 key is left untouched and no longer read.
const CHECKLIST_HIDDEN_KEY = 'travelwise.checklistHidden.v2';

/** Reads the web-only "hidden" flag; native keeps it in component state only. */
function readChecklistHidden(key: string): boolean {
  if (Platform.OS !== 'web') return false;
  try {
    return (globalThis as { localStorage?: Storage }).localStorage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeChecklistHidden(key: string) {
  if (Platform.OS !== 'web') return;
  try {
    (globalThis as { localStorage?: Storage }).localStorage?.setItem(key, '1');
  } catch {
    // Storage can be blocked; the in-memory state still hides the card for this visit.
  }
}

export default function OverviewScreen() {
  const theme = useTheme();
  const {
    trip,
    trips,
    members,
    ideas,
    polls,
    votesByPoll,
    itinerary,
    joinTrip,
    switchTrip,
    refresh,
    isOrganizer,
    userId,
  } = useTrip();
  const { status } = useTripState();
  const { session, signOut } = useAuth();
  const [inviteStatus, setInviteStatus] = useState<{ tripId: string; text: string; link: string }>();
  // Hidden state is per trip: native keeps the trip id in component state, web also persists it.
  const [dismissedTripId, setDismissedTripId] = useState<string>();
  const checklistKey = `${CHECKLIST_HIDDEN_KEY}.${userId}.${trip.id}`;
  const storedHidden = useMemo(() => readChecklistHidden(checklistKey), [checklistKey]);
  const checklistHidden = dismissedTripId === trip.id || storedHidden;
  const [showTrips, setShowTrips] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [tripError, setTripError] = useState<string>();
  const [showJoin, setShowJoin] = useState(false);
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string>();
  // A removal starts as a confirmation on one member's row. Only "Yes, remove" sends the request.
  const [membersOpen, setMembersOpen] = useState(false);
  const [removal, setRemoval] = useState<{ tripId: string; memberId: string; removing: boolean }>();
  const [memberError, setMemberError] = useState<string>();
  const [planStatus, setPlanStatus] = useState<{ tripId: string; text: string }>();
  const { days, nights } = tripLength(trip);
  const organizer = members.find((member) => member.role === 'organizer');
  const openVotes = polls.filter((poll) => isPollOpen(poll)).length;
  const nextPoll = polls.find((poll) => !poll.resolvedAt);
  const ideasReady = ideas.filter((idea) => idea.status === 'open' || idea.status === 'proposed').length;
  const isTokyoSample = trip.name === 'Tokyo & Kyoto 2027';
  // Feature the first day that has plans.
  const featuredDay = itinerary.find((day) => day.items.length > 0) ?? itinerary[0];
  // Each row reflects what this user did in the current trip.
  const suggestedIdea = ideas.some((idea) => idea.addedBy === userId);
  const startedPoll = polls.some((poll) => poll.createdBy === userId);
  const hasStop = itinerary.some((day) => day.items.length > 0);
  const openPoll = polls.find((poll) => isPollOpen(poll));
  const votedOnPoll = polls.some((poll) => votesByPoll[poll.id]?.[userId] !== undefined);
  const checklist: ChecklistRowProps[] = [
    { label: '1. Add a place to visit', done: suggestedIdea, href: '/suggest' },
    { label: '2. Start a poll for the group', done: startedPoll, href: { pathname: '/decisions', params: { compose: '1' } } },
    // Stops only come from a closed poll with a winning idea, so link to the poll that can still produce one.
    {
      label: '3. Put the winner on the schedule',
      done: hasStop,
      href: openPoll
        ? { pathname: '/decisions', params: { pollId: openPoll.id, compose: '0' } }
        : { pathname: '/decisions', params: { compose: '1' } },
    },
    {
      label: '4. Vote on a poll',
      done: votedOnPoll,
      href: nextPoll ? { pathname: '/decisions', params: { pollId: nextPoll.id, compose: '0' } } : '/decisions',
    },
  ];
  // Render nothing until the trip has loaded; hide automatically once every row is done.
  const checklistOpen =
    status === 'ready' && isOrganizer && !checklistHidden && checklist.some((row) => !row.done);

  const needsVote = polls.filter(
    (poll) => !poll.cancelledAt && isPollOpen(poll) && votesByPoll[poll.id]?.[userId] === undefined,
  );
  const nextUp = useMemo(() => getNextUp(trip.startDate, days, itinerary), [trip.startDate, days, itinerary]);

  const sharePlan = async () => {
    const text = buildPlanText(trip, itinerary);
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(text);
        setPlanStatus({ tripId: trip.id, text: 'Plan copied.' });
      } else {
        const result = await Share.share({ message: text });
        if (result.action === Share.sharedAction) setPlanStatus({ tripId: trip.id, text: 'Plan copied.' });
      }
    } catch {
      setPlanStatus({ tripId: trip.id, text: 'Could not copy the plan.' });
    }
  };

  // Invite shows the link in the card; the Copy link button does the copying.
  const invite = () => {
    setInviteStatus({ tripId: trip.id, text: '', link: getInviteLink(trip.inviteCode) });
  };

  const copyInvite = async () => {
    if (!inviteStatus) return;
    const { link } = inviteStatus;
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(link);
        setInviteStatus({ tripId: trip.id, text: 'Invite link copied.', link });
      } else {
        await Share.share({
          message: `Join "${trip.name}" on TravelWise: ${link}\nInvite code: ${trip.inviteCode}`,
        });
      }
    } catch {
      setInviteStatus({ tripId: trip.id, text: 'Select and copy the invite link.', link });
    }
  };

  const removeMember = async (memberId: string) => {
    setRemoval({ tripId: trip.id, memberId, removing: true });
    setMemberError(undefined);
    try {
      await removeTripMember(trip.id, memberId);
      await refresh();
    } catch (error) {
      setMemberError(errorMessage(error));
    } finally {
      setRemoval(undefined);
    }
  };

  const join = async () => {
    if (joining || code.trim().length !== 8) return;
    setJoining(true);
    setJoinError(undefined);
    try {
      await joinTrip(code);
      setShowJoin(false);
      setCode('');
    } catch (error) {
      setJoinError(errorMessage(error));
    } finally {
      setJoining(false);
    }
  };

  const leave = () =>
    confirmAction('Sign out?', `You're signed in as ${session?.user.email ?? 'this account'}.`, 'Sign Out', () => {
      signOut()
        .then(() => router.replace('/sign-in'))
        .catch((error) => showError('Sign out failed', errorMessage(error)));
    });

  return (
    <Screen title="Trip Overview">
      <View style={styles.tripRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Trips. Current trip: ${trip.name}`}
          accessibilityState={{ expanded: showTrips }}
          hitSlop={8}
          onPress={() => setShowTrips((current) => !current)}
          style={[styles.tripChip, { backgroundColor: theme.backgroundSelected }]}>
          <View style={[styles.tripDot, { backgroundColor: theme.primary }]} />
          <ThemedText type="caption" style={styles.bold} numberOfLines={1}>
            Trips · {trip.name}
          </ThemedText>
          <Icon name="chevronDown" size={10} color={theme.textSecondary} />
        </Pressable>
        <Pressable
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => router.push('/trips')}
          style={({ pressed }) => [styles.myTrips, pressed && styles.pressed]}>
          <ThemedText type="caption" themeColor="primary" style={styles.bold}>
            My trips
          </ThemedText>
        </Pressable>
      </View>
      {showTrips && (
        <Card style={styles.tripSwitcher}>
          <ThemedText type="smallBold">Your trips</ThemedText>
          {trips.map((entry) => {
            const active = entry.id === trip.id;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: switching || active }}
                disabled={switching || active}
                onPress={async () => {
                  setSwitching(true);
                  setTripError(undefined);
                  try {
                    await switchTrip(entry.id);
                    setShowTrips(false);
                  } catch (error) {
                    setTripError(errorMessage(error));
                  } finally {
                    setSwitching(false);
                  }
                }}
                style={[styles.tripOption, active && { backgroundColor: theme.backgroundSelected }]}>
                <View style={styles.flex}>
                  <ThemedText type="caption" style={styles.bold}>{entry.name}</ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary">{entry.destination}</ThemedText>
                </View>
                {active ? <Badge label="Current" tone="primary" /> : <Icon name="chevronRight" size={13} color={theme.textSecondary} />}
              </Pressable>
            );
          })}
          {tripError && <ThemedText type="caption" themeColor="warning">{tripError}</ThemedText>}
          <Button
            label={showCreate ? 'Hide trip form' : 'Create a trip'}
            icon="addPlace"
            variant="outline"
            onPress={() => setShowCreate((visible) => !visible)}
          />
        </Card>
      )}
      {showTrips && showCreate && (
        <CreateTripForm onCreated={() => {
          setShowCreate(false);
          setShowTrips(false);
        }} />
      )}

      <Card style={styles.heroCard}>
        {isTokyoSample && <HeroArt />}
        <View style={styles.heroBody}>
          <ThemedText type="display">{trip.name}</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">{trip.destination}</ThemedText>
          <View style={styles.heroMeta}>
            <Icon name="calendar" size={14} color={theme.textSecondary} />
            <ThemedText type="caption" themeColor="textSecondary">
              {formatTripDates(trip)}
            </ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              •
            </ThemedText>
            <ThemedText type="caption" themeColor="textSecondary" style={styles.flex}>
              {days} Days · {nights} Nights · {members.length} Trip{' '}
              {members.length === 1 ? 'Member' : 'Members'}
            </ThemedText>
          </View>
        </View>
      </Card>
      {status === 'ready' && (
        <ThemedText type="caption" themeColor="textSecondary">
          {isOrganizer
            ? 'Anyone with the invite code can join. Everyone can suggest places and vote. The organizer starts the schedule from the winning poll.'
            : 'You can suggest places, like them and vote. The organizer schedules the winners.'}
        </ThemedText>
      )}

      {status === 'ready' && needsVote.length > 0 && (
        <Card style={styles.glanceCard}>
          <ThemedText type="smallBold" accessibilityRole="header">Needs your vote</ThemedText>
          {needsVote.map((poll) => (
            <View key={poll.id} style={styles.voteRow}>
              <View style={styles.flex}>
                <ThemedText type="caption" style={styles.bold}>{poll.question}</ThemedText>
                {pollSlot(poll) !== '' && (
                  <ThemedText type="caption" themeColor="textSecondary">{pollSlot(poll)}</ThemedText>
                )}
                <ThemedText type="caption" themeColor="textSecondary">
                  Closes {formatClose(poll.closesAt)}
                </ThemedText>
                {isWaitingOver24h(poll) && (
                  <ThemedText type="caption" style={styles.bold}>
                    Open for over 24 hours. Your vote is still needed.
                  </ThemedText>
                )}
              </View>
              <Button
                label="Vote"
                size="small"
                onPress={() => router.navigate({ pathname: '/decisions', params: { pollId: poll.id, compose: '0' } })}
                style={styles.touch44}
              />
            </View>
          ))}
        </Card>
      )}

      {status === 'ready' && nextUp.kind !== 'over' && (
        <Card style={styles.glanceCard}>
          <ThemedText type="smallBold" accessibilityRole="header">Next up</ThemedText>
          {nextUp.kind === 'before' && (
            <ThemedText type="caption" themeColor="textSecondary">
              Trip starts in {nextUp.daysLeft} {nextUp.daysLeft === 1 ? 'day' : 'days'}
            </ThemedText>
          )}
          {nextUp.kind === 'none' && (
            <ThemedText type="caption" themeColor="textSecondary">Nothing scheduled today</ThemedText>
          )}
          {nextUp.kind === 'stop' && (
            <View style={styles.voteRow}>
              <View style={styles.flex}>
                <ThemedText type="caption" style={styles.bold}>{nextUp.item.title}</ThemedText>
                <ThemedText type="caption" themeColor="textSecondary">
                  {nextUp.current ? 'Now · ' : ''}{shortTime(nextUp.item.startTime)} to {shortTime(nextUp.item.endTime)}
                </ThemedText>
                {nextUp.item.address !== '' && (
                  <ThemedText type="caption" themeColor="textSecondary">{nextUp.item.address}</ThemedText>
                )}
              </View>
              <Button
                label="Open day"
                size="small"
                variant="outline"
                onPress={() => router.navigate({ pathname: '/itinerary', params: { day: String(nextUp.day) } })}
                style={styles.touch44}
              />
            </View>
          )}
        </Card>
      )}

      {status === 'ready' && (
        <Card style={styles.glanceCard}>
          <ThemedText type="smallBold" accessibilityRole="header">Plan at a glance</ThemedText>
          {itinerary.map((day) => (
            <Pressable
              key={day.day}
              accessibilityRole="link"
              accessibilityLabel={`Open day ${day.day}`}
              onPress={() => router.navigate({ pathname: '/itinerary', params: { day: String(day.day) } })}
              style={({ pressed }) => [styles.glanceDay, pressed && styles.pressed]}>
              <ThemedText type="caption" style={styles.bold}>
                Day {day.day} · {formatDay(trip.startDate, day.day - 1)}
              </ThemedText>
              {day.items.length === 0 ? (
                <ThemedText type="caption" themeColor="textSecondary">Nothing planned yet</ThemedText>
              ) : (
                day.items.map((item) => (
                  <ThemedText key={item.id} type="caption" themeColor="textSecondary" numberOfLines={1}>
                    {shortTime(item.startTime)} {item.title}
                  </ThemedText>
                ))
              )}
            </Pressable>
          ))}
          <Button label="Share plan" variant="outline" icon="invite" onPress={sharePlan} style={styles.touch44} />
          {planStatus?.tripId === trip.id && (
            <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
              {planStatus.text}
            </ThemedText>
          )}
        </Card>
      )}

      {checklistOpen && (
        <Card style={styles.checklist}>
          <View style={styles.checklistHeader}>
            <ThemedText type="smallBold" accessibilityRole="header" style={styles.flex}>
              Get started
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss get started checklist"
              hitSlop={8}
              onPress={() => {
                writeChecklistHidden(checklistKey);
                setDismissedTripId(trip.id);
              }}
              style={({ pressed }) => [styles.minTarget, pressed && styles.pressed]}>
              <ThemedText type="caption" themeColor="primary" style={styles.bold}>
                Dismiss checklist
              </ThemedText>
            </Pressable>
          </View>
          {checklist.map((row) => (
            <ChecklistRow key={row.label} {...row} />
          ))}
        </Card>
      )}

      <SectionHeader
        title="Trip Members"
        badge={<Badge label={String(members.length)} />}
        trailing={
          <Pressable
            accessibilityRole="button"
            onPress={invite}
            hitSlop={8}
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Icon name="invite" size={13} color={theme.primary} />
            <ThemedText type="caption" themeColor="primary" style={styles.bold}>
              Invite
            </ThemedText>
          </Pressable>
        }
      />
      <Card style={styles.membersCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={membersOpen ? 'Hide trip members' : 'Show trip members'}
          accessibilityState={{ expanded: membersOpen }}
          onPress={() => setMembersOpen((open) => !open)}
          style={({ pressed }) => [styles.memberDropdown, pressed && styles.pressed]}>
          <AvatarStack members={members} size={36} max={5} />
          <ThemedText type="smallBold" style={styles.flex}>
            {members.length} {members.length === 1 ? 'member' : 'members'}
          </ThemedText>
          <ThemedText type="caption" themeColor="primary" style={styles.bold}>
            {membersOpen ? 'Hide' : 'Show'}
          </ThemedText>
          <Icon
            name={membersOpen ? 'chevronDown' : 'chevronRight'}
            size={14}
            color={theme.primary}
          />
        </Pressable>
        <View style={styles.membersMeta}>
          {organizer && (
            <ThemedText type="caption" themeColor="textSecondary">
              Organizer: {organizer.name}
            </ThemedText>
          )}
          <ThemedText type="mono" themeColor="textSecondary" selectable>
            Invite code: {trip.inviteCode}
          </ThemedText>
        </View>
      </Card>
      {membersOpen && (
      <Card style={styles.memberList}>
        {members.map((member) => {
          const isOrganizerRow = member.role === 'organizer';
          const isMe = member.id === userId;
          const confirming = removal?.tripId === trip.id && removal.memberId === member.id;
          const canRemove = isOrganizer && !isOrganizerRow && !isMe;
          return (
            <View key={member.id} style={styles.memberRow}>
              <View style={styles.memberLine}>
                <Avatar member={member} size={36} />
                <ThemedText type="smallBold" style={styles.flex} numberOfLines={1}>
                  {member.name}
                  {isMe ? ' (you)' : ''}
                </ThemedText>
                {isOrganizerRow && <Badge label="Organizer" tone="primary" />}
                {canRemove && !confirming && (
                  <Button
                    label="Remove"
                    variant="outline"
                    size="small"
                    onPress={() => {
                      setMemberError(undefined);
                      setRemoval({ tripId: trip.id, memberId: member.id, removing: false });
                    }}
                    style={styles.touch44}
                  />
                )}
              </View>
              {confirming && (
                <View style={styles.memberConfirm}>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Remove {member.name} from this trip? They can rejoin with the invite code.
                  </ThemedText>
                  <View style={styles.memberActions}>
                    <Button
                      label={removal.removing ? 'Removing…' : 'Yes, remove'}
                      variant="primary"
                      size="small"
                      disabled={removal.removing}
                      onPress={() => void removeMember(member.id)}
                      style={[styles.touch44, styles.flex]}
                    />
                    <Button
                      label="Cancel"
                      variant="outline"
                      size="small"
                      disabled={removal.removing}
                      onPress={() => setRemoval(undefined)}
                      style={[styles.touch44, styles.flex]}
                    />
                  </View>
                </View>
              )}
            </View>
          );
        })}
        {memberError && <ThemedText type="caption" themeColor="warning">{memberError}</ThemedText>}
      </Card>
      )}
      {inviteStatus?.tripId === trip.id && (
        <Card style={styles.inviteCard}>
          <ThemedText type="smallBold">Invite link</ThemedText>
          <View style={styles.inviteRow}>
            <ThemedText type="caption" themeColor="primary" selectable style={styles.flex}>
              {inviteStatus.link}
            </ThemedText>
            <Button label="Copy link" variant="outline" size="small" onPress={copyInvite} style={styles.touch44} />
          </View>
          {inviteStatus.text !== '' && (
            <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
              {inviteStatus.text}
            </ThemedText>
          )}
        </Card>
      )}
      {showJoin ? (
        <Card style={styles.joinCard}>
          <Field
            label="Invite code for another trip"
            value={code}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={8}
            onChangeText={setCode}
            onSubmitEditing={join}
          />
          {joinError && <ThemedText type="caption" themeColor="warning">{joinError}</ThemedText>}
          <Button label={joining ? 'Joining…' : 'Join Trip'} disabled={joining || code.trim().length !== 8} onPress={join} />
          <Button label="Cancel" variant="outline" disabled={joining} onPress={() => setShowJoin(false)} />
        </Card>
      ) : (
        <Button
          label="Join another trip"
          variant="outline"
          size="small"
          onPress={() => setShowJoin(true)}
          style={styles.touch44}
        />
      )}

      <SectionHeader title="Next steps" />
      <View style={styles.actions}>
        <ActionRow
          href={ideas.length ? '/ideas' : '/suggest'}
          icon="idea"
          title={ideas.length ? 'Ideas' : 'Suggest the first place'}
          badge={`${ideas.length} suggestions`}
          badgeTone="accent"
          subtitle="Browse and suggest activities"
        />
        {openVotes ? (
          <ActionRow
            href={{
              pathname: '/decisions',
              params: nextPoll ? { pollId: nextPoll.id, compose: '0' } : ideasReady >= 2 ? { compose: '1' } : {},
            }}
            icon="vote"
            title={!nextPoll && ideasReady >= 2 ? 'Create a poll' : 'Polls'}
            badge={`${openVotes} open ${openVotes === 1 ? 'poll' : 'polls'}`}
            badgeTone="warning"
            subtitle={nextPoll ? 'Vote or review the result' : 'Turn ideas into a group decision'}
          />
        ) : (
          <ActionRow
            href="/ideas"
            icon="vote"
            title="Start the next poll from Ideas"
            badge="Next step"
            badgeTone="primary"
            subtitle="Pick ideas to put to the group"
          />
        )}
        <ActionRow
          href={{ pathname: '/itinerary', params: { day: String(featuredDay.day) } }}
          icon="calendar"
          title="Itinerary"
          badge={`Day ${featuredDay.day}`}
          badgeTone="neutral"
          subtitle={`View your trip schedule · Day ${featuredDay.day}: ${summarizeDay(featuredDay)}`}
        />
      </View>

      {isOrganizer && (
        <>
          <SectionHeader title="Organizer tools" />
          <ActionRow href={'/operations' as Href} icon="vote" title="Operations dashboard" badge="Organizer" badgeTone="primary" subtitle="Review trip activity and export a summary" />
        </>
      )}

      <SectionHeader title="Exploration Map" />
      <ActionRow href={'/ideas?view=map' as Href} icon="map" title="View places on the map" badge={`${ideas.filter((idea) => idea.coordinates).length} located`} badgeTone="neutral" subtitle="Explore saved places and directions" />

      <Button label="Sign out" variant="secondary" size="small" onPress={leave} style={[styles.signOut, styles.touch44]} />
    </Screen>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sat, Dec 8 at 6:00 PM" in the device time zone. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** A poll that has been open for more than 24 hours, so members who have not voted are flagged. */
function isWaitingOver24h(poll: Poll, now = Date.now()) {
  if (!poll.createdAt) return false;
  return now - new Date(poll.createdAt).getTime() > DAY_MS;
}

function formatClose(iso: string) {
  const d = new Date(iso);
  const hour = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()} at ${hour}:${minutes} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

function pollSlot(poll: Poll) {
  if (!poll.plannedDay) return '';
  const times = poll.plannedStart && poll.plannedEnd ? ` · ${shortTime(poll.plannedStart)} to ${shortTime(poll.plannedEnd)}` : '';
  return `Day ${poll.plannedDay}${times}`;
}

type NextUp =
  | { kind: 'before'; daysLeft: number }
  | { kind: 'over' }
  | { kind: 'none' }
  | { kind: 'stop'; day: number; item: ItineraryDay['items'][number]; current: boolean };

/** Finds the current or next stop today using the device clock. */
function getNextUp(startDate: string, totalDays: number, itinerary: ItineraryDay[]): NextUp {
  const now = new Date();
  const [y, m, d] = startDate.split('-').map(Number);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const offset = Math.round((todayUtc - Date.UTC(y, m - 1, d)) / 86_400_000);
  if (offset < 0) return { kind: 'before', daysLeft: -offset };
  if (offset >= totalDays) return { kind: 'over' };
  const day = itinerary.find((entry) => entry.day === offset + 1);
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const stops = [...(day?.items ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const item = stops.find((stop) => shortTime(stop.endTime) > clock);
  if (!day || !item) return { kind: 'none' };
  return { kind: 'stop', day: day.day, item, current: shortTime(item.startTime) <= clock };
}

type ChecklistRowProps = {
  label: string;
  done: boolean;
  href: Href;
};

/** Done rows are plain text; open rows link to the screen where the step happens. */
function ChecklistRow({ label, done, href }: ChecklistRowProps) {
  const theme = useTheme();

  if (done) {
    return (
      <View style={styles.checkRow} accessibilityLabel={`${label}, done`}>
        <Icon name="checkCircle" size={18} color={theme.primary} />
        <ThemedText type="caption" themeColor="textSecondary" style={styles.flex}>
          {label}
        </ThemedText>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => router.navigate(href)}
      style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}>
      <View style={[styles.checkEmpty, { borderColor: theme.textSecondary }]} />
      <ThemedText type="caption" themeColor="primary" style={[styles.flex, styles.bold]}>
        {label}
      </ThemedText>
      <Icon name="chevronRight" size={12} color={theme.textSecondary} />
    </Pressable>
  );
}

type ActionRowProps = {
  href: Href;
  icon: IconName;
  title: string;
  badge: string;
  badgeTone: BadgeTone;
  subtitle: string;
};

function ActionRow({ href, icon, title, badge, badgeTone, subtitle }: ActionRowProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.navigate(href)}
      style={({ pressed }) => pressed && styles.pressed}>
      <Card style={styles.actionCard}>
        <View style={[styles.actionIcon, { backgroundColor: theme.backgroundElement }]}>
          <Icon name={icon} size={20} color={theme.primary} />
        </View>
        <View style={styles.actionText}>
          <View style={styles.actionTitle}>
            <ThemedText type="smallBold">{title}</ThemedText>
            <Badge label={badge} tone={badgeTone} />
          </View>
          <ThemedText type="caption" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>
        <Icon name="chevronRight" size={12} color={theme.textSecondary} />
      </Card>
    </Pressable>
  );
}

const SKYLINE = [34, 52, 28, 66, 44, 110, 38, 58, 30, 74, 48, 36, 62, 26, 50, 40];

/** Dusk skyline illustration. Placeholder until real destination photos are available. */
function HeroArt() {
  return (
    <View style={styles.hero} accessibilityRole="image" accessibilityLabel="Tokyo skyline at dusk">
      <View style={styles.skyline}>
        {SKYLINE.map((height, index) => (
          <View
            key={index}
            style={[styles.building, { height }, height > 100 && styles.tower]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  glanceCard: {
    gap: Spacing.two,
  },
  voteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  glanceDay: {
    minHeight: 44,
    justifyContent: 'center',
    gap: Spacing.half,
  },
  tripSwitcher: {
    gap: Spacing.two,
  },
  tripOption: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radius.small,
  },
  joinCard: {
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
  pressed: {
    opacity: 0.7,
  },
  minTarget: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  touch44: {
    minHeight: 44,
  },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  myTrips: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
  tripChip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minHeight: 44,
    gap: Spacing.one + 2,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  checklist: {
    gap: Spacing.two,
  },
  checklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  checkRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  checkEmpty: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
  },
  signOut: {
    alignSelf: 'center',
    marginTop: Spacing.two,
  },
  tripDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  heroCard: {
    padding: 0,
    overflow: 'hidden',
  },
  hero: {
    height: 150,
    justifyContent: 'flex-end',
    backgroundColor: '#4A3F82',
    backgroundImage: 'linear-gradient(180deg, #2B2F6B 0%, #7A5596 50%, #E88F7A 85%, #F6C38F 100%)',
  },
  skyline: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  building: {
    flex: 1,
    backgroundColor: 'rgba(22, 20, 52, 0.82)',
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  tower: {
    flex: 0.35,
    backgroundColor: '#F2683C',
  },
  heroBody: {
    padding: Spacing.three,
    gap: Spacing.one,
  },
  heroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    marginTop: Spacing.one,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    minHeight: 44,
  },
  inviteCard: {
    gap: Spacing.two,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  membersCard: {
    gap: Spacing.two,
  },
  memberDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
  },
  membersMeta: {
    gap: Spacing.one,
    flexShrink: 1,
  },
  memberList: {
    gap: Spacing.one,
  },
  memberRow: {
    gap: Spacing.one,
  },
  memberLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
  },
  memberConfirm: {
    gap: Spacing.two,
    paddingBottom: Spacing.one,
  },
  memberActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  actions: {
    gap: Spacing.two,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    flex: 1,
    gap: Spacing.half,
  },
  actionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  mapCard: {
    padding: Spacing.two,
    gap: Spacing.two,
  },
  mapFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.one,
    paddingBottom: Spacing.half,
  },
});
