import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { CATEGORY_ICON, Icon } from '@/components/icon';
import { PollForm } from '@/components/poll-form';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { START_TIMES, TIME_SLOTS, TimeDropdown } from '@/components/time-dropdown';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { IdeasMap } from '@/components/ui/ideas-map';
import { Segmented } from '@/components/ui/segmented';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage, useTrip } from '@/context/trip-context';
import { IDEA_CATEGORIES, isPollOpen, type Idea, type IdeaCategory } from '@/data/trip';
import { showError } from '@/lib/alert';
import { useTheme } from '@/hooks/use-theme';
import { removeIdea, scheduleIdea } from '@/lib/trip-api';

type ViewMode = 'cards' | 'map';
type Filter = IdeaCategory | 'All';

export default function IdeasScreen() {
  const theme = useTheme();
  const { ideas, polls, itinerary, createPoll } = useTrip();
  // The view mode lives in the URL so other screens can link straight to the map.
  const params = useLocalSearchParams<{ view?: string; compose?: string }>();
  const view: ViewMode = params.view === 'map' ? 'map' : 'cards';
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  // The idea whose poll form is open. Nothing is created until the form's Create Poll button.
  const [pollIdea, setPollIdea] = useState<Idea>();
  // The form also opens with nothing pre-selected (Compare Ideas in a Poll), which has no starting idea.
  const [pollOpenLocal, setPollOpenLocal] = useState(false);
  // Other screens open the same form with ?compose=poll (Polls tab "New poll", the checklist).
  const pollOpen = pollOpenLocal || params.compose === 'poll';
  const setPollOpen = (open: boolean) => {
    setPollOpenLocal(open);
    if (!open && params.compose) router.setParams({ compose: undefined });
  };
  const linkedIdeaIds = new Set(
    polls.filter((poll) => !poll.resolvedAt).flatMap((poll) => poll.options.map((option) => option.ideaId))
  );
  const pollableIdeas = ideas.filter((idea) =>
    (idea.status === 'open' || idea.status === 'proposed') && !linkedIdeaIds.has(idea.id)
  );

  const q = query.trim().toLowerCase();
  const matchesQuery = (idea: Idea) =>
    !q || idea.title.toLowerCase().includes(q) || idea.description.toLowerCase().includes(q);
  const searched = ideas.filter(matchesQuery);
  const visible = searched.filter((idea) => filter === 'All' || idea.category === filter);
  const filters: Filter[] = ['All', ...IDEA_CATEGORIES];

  return (
    <Screen
      title="Ideas"
      floating={
        <Button
          label="Add a place"
          icon="addPlace"
          pill
          onPress={() => router.push('/suggest')}
          style={styles.fab}
        />
      }>
      <Segmented<ViewMode>
        value={view}
        onChange={(next) => router.setParams({ view: next })}
        options={[
          { value: 'cards', label: 'Cards', icon: 'cards' },
          { value: 'map', label: 'Map View', icon: 'map' },
        ]}
      />

      {ideas.filter((idea) => idea.status === 'open' || idea.status === 'proposed').length >= 2 && (
        <Button
          label="Compare Ideas in a Poll"
          icon="vote"
          variant="outline"
          onPress={() => { setPollIdea(undefined); setPollOpen(true); }}
        />
      )}

      <View
        style={[styles.search, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Icon name="search" size={14} color={theme.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search spots, cafes, attractions..."
          placeholderTextColor={theme.textSecondary}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={[styles.searchInput, { color: theme.text }]}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filters}>
        {filters.map((item) => {
          const selected = item === filter;
          const count =
            item === 'All'
              ? searched.length
              : searched.filter((idea) => idea.category === item).length;
          return (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilter(item)}
              style={[
                styles.filterChip,
                { backgroundColor: selected ? theme.primary : theme.backgroundElement },
              ]}>
              <ThemedText
                type="caption"
                style={[styles.bold, { color: selected ? theme.onPrimary : theme.text }]}>
                {item}
              </ThemedText>
              <ThemedText
                type="mono"
                style={{ color: selected ? theme.onPrimary : theme.textSecondary }}>
                {count}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>

      {view === 'map' && (
        <Card style={styles.mapCard}>
          <IdeasMap ideas={visible} />
        </Card>
      )}

      {visible.length === 0 && (
        <Card style={styles.empty}>
          <ThemedText type="smallBold">{ideas.length ? 'No ideas match' : 'Add your first place'}</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {ideas.length ? 'Try a different search or category.' : 'Add a place or activity the group could do.'}
          </ThemedText>
        </Card>
      )}

      {visible.map((idea) =>
        view === 'cards' ? (
          <IdeaCard
            key={idea.id}
            idea={idea}
            polls={polls}
            itinerary={itinerary}
            onStartPoll={(idea) => { setPollIdea(idea); setPollOpen(true); }}
          />
        ) : (
          <IdeaRow key={idea.id} idea={idea} />
        )
      )}

      <View style={styles.listEnd} />

      {pollOpen && (
        <PollForm
          key={pollIdea?.id ?? 'compare'}
          idea={pollIdea}
          ideas={pollableIdeas}
          onClose={() => { setPollOpen(false); setPollIdea(undefined); }}
          onCreate={createPoll}
          onCreated={(pollId) => {
            setPollOpen(false);
            setPollIdea(undefined);
            router.navigate({ pathname: '/decisions', params: { pollId } });
          }}
        />
      )}
    </Screen>
  );
}

// Same check as IdeasMap uses to decide whether an idea gets a pin.
function hasMapCoordinates(idea: Idea) {
  const coordinates = idea.coordinates;
  return !!coordinates && Number.isFinite(coordinates.latitude) && Number.isFinite(coordinates.longitude)
    && Math.abs(coordinates.latitude) <= 90 && Math.abs(coordinates.longitude) <= 180;
}

function IdeaCard({
  idea,
  polls,
  itinerary,
  onStartPoll,
}: {
  idea: Idea;
  polls: ReturnType<typeof useTrip>['polls'];
  itinerary: ReturnType<typeof useTrip>['itinerary'];
  onStartPoll: (idea: Idea) => void;
}) {
  const theme = useTheme();
  const { toggleLike, memberById, isOrganizer, refresh, trip } = useTrip();
  const [scheduling, setScheduling] = useState(false);
  const [day, setDay] = useState(1);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [saving, setSaving] = useState(false);
  const [scheduleError, setScheduleError] = useState<string>();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string>();
  const author = memberById(idea.addedBy);
  const mapNote = hasMapCoordinates(idea)
    ? null
    : idea.address
      ? 'Not on the map yet. We could not find this place.'
      : 'Not on the map yet. Add an address to place it.';
  const relatedPoll = polls.find((poll) =>
    poll.options.some((option) => option.ideaId === idea.id)
  );
  const hasPoll = idea.status === 'poll' || (idea.status === 'proposed' && !!relatedPoll);
  const votingOpen = !!relatedPoll && isPollOpen(relatedPoll);
  const scheduledDay = idea.status === 'confirmed'
    ? itinerary.find((day) =>
        day.items.some((item) =>
          item.status === 'confirmed' &&
          !!relatedPoll && item.sourcePollId === relatedPoll.id
        )
      )?.day
    : undefined;

  const tripDays = Math.max(
    1,
    Math.round((Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86400000) + 1 || 1
  );
  const canSchedule = isOrganizer && !hasPoll && idea.status !== 'confirmed';
  const timeValid = end > start;
  const submitSchedule = async () => {
    if (!timeValid || saving) return;
    setSaving(true);
    setScheduleError(undefined);
    try {
      await scheduleIdea(idea.id, { day, start, end });
      await refresh();
      setScheduling(false);
      router.navigate({ pathname: '/itinerary', params: { day: String(day) } });
    } catch (error) {
      setScheduleError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const like = () =>
    toggleLike(idea.id).catch((error) => showError("Couldn't update like", errorMessage(error)));

  return (
    <Card style={styles.ideaCard}>
      <View style={styles.ideaTop}>
        <View style={[styles.ideaIcon, { backgroundColor: theme.primarySoft }]}>
          <Icon name={CATEGORY_ICON[idea.category]} size={20} color={theme.primary} />
        </View>
        <View style={styles.flex}>
          <View style={styles.ideaMeta}>
            <Badge label={idea.category} />
            <ThemedText type="mono" themeColor="primary">
              {idea.price}
            </ThemedText>
          </View>
          <ThemedText type="heading">{idea.title}</ThemedText>
        </View>
      </View>

      <ThemedText type="caption" themeColor="textSecondary">
        {idea.description}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">
        {idea.address || 'Address not provided'}
      </ThemedText>
      {mapNote && (
        <ThemedText type="caption" themeColor="textSecondary">
          {mapNote}
        </ThemedText>
      )}

      <View style={styles.addedBy}>
        <Avatar member={author} size={18} />
        <ThemedText type="caption" style={styles.bold}>
          Added by {author.name}
        </ThemedText>
      </View>

      <View style={[styles.ideaFooter, { borderTopColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={idea.likedByMe ? 'Remove like' : 'Like'}
          accessibilityState={{ selected: idea.likedByMe }}
          hitSlop={10}
          onPress={like}
          style={({ pressed }) => [styles.like, pressed && styles.pressed]}>
          <Icon
            name={idea.likedByMe ? 'heartFill' : 'heart'}
            size={15}
            color={idea.likedByMe ? theme.heart : theme.textSecondary}
          />
          <ThemedText type="caption" style={styles.bold}>
            {idea.likes}
          </ThemedText>
        </Pressable>

        <View style={styles.ideaActions}>
          {hasPoll ? (
            <>
              <Badge
                label={relatedPoll ? (votingOpen ? 'Voting open' : 'Voting closed') : 'In Polls'}
                icon="vote"
                tone="info"
              />
              <Button
                label={relatedPoll ? (votingOpen ? 'View Poll' : 'View Results') : 'Open Polls'}
                icon="chevronRight"
                variant="outline"
                size="small"
                onPress={() =>
                  router.navigate({
                    pathname: '/decisions',
                    params: relatedPoll ? { pollId: relatedPoll.id } : {},
                  })
                }
              />
            </>
          ) : idea.status === 'confirmed' ? (
            <>
              <Badge
                label={scheduledDay ? `Scheduled · Day ${scheduledDay}` : 'On itinerary'}
                icon="checkCircle"
                tone="primary"
              />
              <Button
                label="View Itinerary"
                icon="calendar"
                variant="secondary"
                size="small"
                onPress={() =>
                  router.navigate({
                    pathname: '/itinerary',
                    params: scheduledDay ? { day: String(scheduledDay) } : {},
                  })
                }
              />
            </>
          ) : (
            <>
              <Badge label="No poll yet" />
              <Button
                label="Start a Poll"
                icon="plusCircle"
                size="small"
                onPress={() => onStartPoll(idea)}
              />
            </>
          )}
        </View>
      </View>
      {canSchedule && !scheduling && (
        <Button
          label="Schedule now"
          icon="calendar"
          variant="secondary"
          style={styles.touch}
          onPress={() => {
            setScheduleError(undefined);
            setScheduling(true);
          }}
        />
      )}
      {canSchedule && scheduling && (
        <View style={[styles.schedulePanel, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">Schedule now</ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            Puts this place on the itinerary without a poll. Confirmed stops cannot overlap.
          </ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips}>
            {Array.from({ length: tripDays }, (_, index) => index + 1).map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: day === value, disabled: saving }}
                disabled={saving}
                onPress={() => setDay(value)}
                style={[styles.dayChip, { backgroundColor: day === value ? theme.primary : theme.backgroundElement }]}>
                <ThemedText type="caption" style={[styles.bold, { color: day === value ? theme.onPrimary : theme.text }]}>
                  Day {value}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
          <View style={styles.removeButtons}>
            <TimeDropdown label="Start" value={start} options={START_TIMES} disabled={saving} onChange={setStart} />
            <TimeDropdown label="End" value={end} options={TIME_SLOTS} disabled={saving} onChange={setEnd} />
          </View>
          {!timeValid && (
            <ThemedText type="caption" themeColor="warning">End time must be after start time.</ThemedText>
          )}
          {!!scheduleError && (
            <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
              {scheduleError}
            </ThemedText>
          )}
          <View style={styles.removeButtons}>
            <Button
              label={saving ? 'Scheduling…' : 'Schedule'}
              size="small"
              style={styles.touch}
              disabled={!timeValid || saving}
              onPress={submitSchedule}
            />
            <Button
              label="Cancel"
              size="small"
              variant="outline"
              style={styles.touch}
              disabled={saving}
              onPress={() => setScheduling(false)}
            />
          </View>
        </View>
      )}
          {isOrganizer && (
            <View style={styles.removeArea}>
              {removeError && (
                <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                  {removeError}
                </ThemedText>
              )}
              {hasPoll || idea.status === 'confirmed' ? (
                <ThemedText type="caption" themeColor="textSecondary">
                  {hasPoll
                    ? 'In an open poll. Close it to remove this idea.'
                    : 'On the itinerary. Remove the stop first.'}
                </ThemedText>
              ) : !confirmingRemove ? (
                <Button
                  label="Remove idea"
                  variant="outline"
                  size="small"
                  onPress={() => {
                    setRemoveError(undefined);
                    setConfirmingRemove(true);
                  }}
                />
              ) : (
                <>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Remove “{idea.title}” from the trip? This cannot be undone.
                  </ThemedText>
                  <View style={styles.removeButtons}>
                    <Button
                      label={removing ? 'Removing…' : 'Yes, remove'}
                      size="small"
                      disabled={removing}
                      onPress={async () => {
                        setRemoving(true);
                        try {
                          await removeIdea(idea.id);
                          await refresh();
                        } catch (error) {
                          setRemoveError(errorMessage(error));
                          setConfirmingRemove(false);
                        } finally {
                          setRemoving(false);
                        }
                      }}
                    />
                    <Button label="Cancel" variant="outline" size="small" disabled={removing} onPress={() => setConfirmingRemove(false)} />
                  </View>
                </>
              )}
            </View>
          )}
    </Card>
  );
}

/** Compact row used under the map. */
function IdeaRow({ idea }: { idea: Idea }) {
  const theme = useTheme();
  const { memberById } = useTrip();
  const author = memberById(idea.addedBy);

  return (
    <Card style={styles.ideaRow}>
      <View style={[styles.rowIcon, { backgroundColor: theme.primarySoft }]}>
        <Icon name={CATEGORY_ICON[idea.category]} size={16} color={theme.primary} />
      </View>
      <View style={styles.flex}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {idea.title}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
          {idea.category} · {idea.price}
        </ThemedText>
        <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1}>
          {idea.address || 'Address not provided'} · {author.name}
        </ThemedText>
      </View>
      <Icon name="heartFill" size={12} color={theme.heart} />
      <ThemedText type="caption" style={styles.bold}>
        {idea.likes}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  listEnd: { height: Spacing.six + Spacing.four },
  touch: { minHeight: 44 },
  schedulePanel: {
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
  },
  dayChips: { gap: Spacing.two },
  dayChip: {
    justifyContent: 'center',
    paddingHorizontal: Spacing.three - 4,
    minHeight: 44,
    borderRadius: Radius.pill,
  },
  removeArea: { gap: 8, marginTop: 4 },
  removeButtons: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  flex: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
  pressed: {
    opacity: 0.6,
  },
  fab: {
    boxShadow: '0 4px 12px rgba(0, 60, 50, 0.3)',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 44,
    borderRadius: Radius.small + 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    minHeight: 44,
    paddingVertical: Spacing.two,
  },
  filterScroll: {
    // Let the chips scroll edge to edge, past the screen padding.
    marginHorizontal: -Spacing.three,
    flexGrow: 0,
  },
  filters: {
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 44,
    borderRadius: Radius.pill,
  },
  mapCard: {
    padding: Spacing.two,
    gap: Spacing.two,
  },
  mapCaption: {
    paddingHorizontal: Spacing.one,
    paddingBottom: Spacing.half,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.four,
  },
  ideaCard: {
    gap: Spacing.two,
  },
  ideaTop: {
    flexDirection: 'row',
    gap: Spacing.three - 4,
  },
  ideaIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ideaMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  addedBy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  ideaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    minHeight: 36,
    paddingTop: Spacing.two,
    marginTop: Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  ideaActions: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: Spacing.two,
  },
  like: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
    minHeight: 44,
    minWidth: 44,
  },
  ideaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three - 4,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: Radius.small,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
