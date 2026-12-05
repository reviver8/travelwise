import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage, useTrip } from '@/context/trip-context';
import type { Idea, ItineraryDay } from '@/data/trip';
import { useTheme } from '@/hooks/use-theme';
import { createPollWithSlot } from '@/lib/trip-api';

const MAX_OPTIONS = 8;
const MIN_OPTIONS = 2;
/** Open time is offered between 08:00 and 22:00, in minutes after midnight. */
const DAY_START = 8 * 60;
const DAY_END = 22 * 60;
const SLOT = 30;
/** Open gaps are split into windows of at most one hour, aligned to 30 minutes. */
const MAX_WINDOW = 60;
/** Timeline rows are 44px tall tap targets with a 32px bar inside. Every trip day is shown. */
const TIMELINE_BAR = 32;
const TIMELINE_LABEL_WIDTH = 52;
/** A stop block shows its title only when it is at least this many pixels wide. */
const TIMELINE_LABEL_MIN_PX = 40;

type OpenWindow = { start: number; end: number };
type TemplateId = 'visit' | 'eat' | 'do' | 'add';
type Template = {
  id: TemplateId;
  needsDay: boolean;
  needsWindow: boolean;
  build: (day: number | null, slot: OpenWindow | null) => string;
};

const dayText = (day: number | null) => (day === null ? '___' : String(day));
const startText = (slot: OpenWindow | null) => (slot ? clock(slot.start) : '___');

const TEMPLATES: Template[] = [
  {
    id: 'visit',
    needsDay: true,
    needsWindow: false,
    build: (day) => `Which place should we visit on Day ${dayText(day)}?`,
  },
  {
    id: 'eat',
    needsDay: true,
    needsWindow: true,
    build: (day, slot) => `Where should we eat on Day ${dayText(day)} at ${startText(slot)}?`,
  },
  {
    id: 'do',
    needsDay: true,
    needsWindow: true,
    build: (day, slot) =>
      `What should we do on Day ${dayText(day)} from ${startText(slot)} to ${slot ? clock(slot.end) : '___'}?`,
  },
  {
    id: 'add',
    needsDay: false,
    needsWindow: false,
    build: () => 'Which idea should we add to the trip?',
  },
];

type PollFormProps = {
  /** The idea the poll starts from. It is preselected and named in the suggested question. Omit to start empty. */
  idea?: Idea;
  /** Ideas that can still join a poll. Should include `idea`. */
  ideas: Idea[];
  onClose: () => void;
  onCreate: (question: string, ideaIds: string[]) => Promise<string>;
  onCreated: (pollId: string) => void;
};

/**
 * Bottom sheet for starting a poll from an idea. The day and open time come from the trip's
 * itinerary, the question is built from a template, and options are picked from large place
 * cards, never typed. Nothing is saved until the "Create poll" button is pressed.
 */
export function PollForm({ idea, ideas, onClose, onCreate, onCreated }: PollFormProps) {
  const theme = useTheme();
  const { itinerary, trip, refresh } = useTrip();
  const [dayNumber, setDayNumber] = useState<number | null>(null);
  const [slot, setSlot] = useState<OpenWindow | null>(null);
  const [templateId, setTemplateId] = useState<TemplateId | null>(null);
  // null means the question follows the template. Any typed text takes over until a template is tapped.
  const [customQuestion, setCustomQuestion] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>(idea ? [idea.id] : []);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  // Every eligible idea is listed. Selections that are no longer eligible are ignored.
  const eligibleIds = new Set(ideas.map((entry) => entry.id));
  const choices = selected.filter((id) => eligibleIds.has(id));
  const query = search.trim().toLowerCase();
  const shownIdeas = query ? ideas.filter((entry) => entry.title.toLowerCase().includes(query)) : ideas;
  const atLimit = choices.length >= MAX_OPTIONS;

  const selectedDay = itinerary.find((day) => day.day === dayNumber);
  const dayStops = [...(selectedDay?.items ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const openSlots = selectedDay ? openWindows(dayStops) : [];
  // The chosen window can overlap a stop if the itinerary changed while this form was open.
  const slotConflict = slot && selectedDay ? dayStops.find((stop) => overlapsSlot(stop, slot)) : undefined;
  const conflictReason = slotConflict
    ? `This overlaps ${slotConflict.title} (${slotConflict.startTime} to ${slotConflict.endTime}).`
    : undefined;

  // The default template follows the day and time choices unless a template was tapped.
  const activeTemplateId = templateId ?? (slot ? 'do' : dayNumber !== null ? 'visit' : null);
  const activeTemplate = TEMPLATES.find((template) => template.id === activeTemplateId);
  const suggested = activeTemplate
    ? activeTemplate.build(dayNumber, slot)
    : idea
      ? `Should we add ${idea.title}?`
      : 'Which place should we choose?';
  const question = customQuestion ?? suggested;
  const templateIncomplete =
    customQuestion === null &&
    !!activeTemplate &&
    ((activeTemplate.needsDay && dayNumber === null) || (activeTemplate.needsWindow && slot === null));

  const trimmed = question.trim();
  const needsQuestion = !trimmed;
  const needsMore = choices.length < MIN_OPTIONS;
  const canSubmit = !conflictReason && !needsQuestion && !templateIncomplete && !needsMore && !saving;
  const submitReason = conflictReason
    ? conflictReason
    : needsQuestion
    ? 'Add a question to continue.'
    : templateIncomplete
      ? dayNumber === null
        ? 'Pick a day to finish the question.'
        : 'Pick an open time to finish the question.'
      : needsMore
        ? 'Choose 2 to 8 places to compare.'
        : undefined;

  const pickDay = (day: number) => {
    setError(undefined);
    if (day === dayNumber) return;
    setDayNumber(day);
    setSlot(null);
  };

  const pickSlot = (next: OpenWindow) => {
    setError(undefined);
    setSlot(next);
  };

  const pickTemplate = (id: TemplateId) => {
    setError(undefined);
    setTemplateId(id);
    setCustomQuestion(null);
  };

  const toggle = (id: string) => {
    setError(undefined);
    setSelected((current) => {
      const active = current.filter((entry) => eligibleIds.has(entry));
      if (active.includes(id)) return active.filter((entry) => entry !== id);
      return active.length < MAX_OPTIONS ? [...active, id] : active;
    });
  };

  const submit = async () => {
    if (saving) return;
    if (conflictReason) {
      setError(conflictReason);
      return;
    }
    if (!trimmed) {
      setError('Add a question so the group knows what they are voting on.');
      return;
    }
    if (templateIncomplete) {
      setError(dayNumber === null ? 'Pick a day to finish the question.' : 'Pick an open time to finish the question.');
      return;
    }
    if (choices.length < MIN_OPTIONS) {
      setError('Choose at least two ideas to compare.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      // A picked day and open window are saved with the poll. Otherwise the poll is created as before.
      const pollId =
        slot && dayNumber !== null
          ? await createSlotPoll(trip.id, trimmed, choices, dayNumber, slot)
          : await onCreate(trimmed, choices);
      onCreated(pollId);
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
  };

  /** Same success handling as the context's createPoll: create, then refresh the trip's data. */
  const createSlotPoll = async (
    tripId: string,
    question: string,
    ideaIds: string[],
    day: number,
    slotWindow: OpenWindow
  ) => {
    const pollId = await createPollWithSlot(tripId, question, ideaIds, {
      day,
      start: clockSeconds(slotWindow.start),
      end: clockSeconds(slotWindow.end),
    });
    await refresh();
    return pollId;
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss poll form"
          onPress={saving ? undefined : onClose}
          style={styles.backdrop}
        />
        <View style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <View style={styles.header}>
            <ThemedText type="heading">New poll</ThemedText>
            <Button label="Cancel" size="small" variant="outline" disabled={saving} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <View style={styles.section}>
              <ThemedText type="smallBold">Itinerary at a glance</ThemedText>
              {itinerary.length === 0 ? (
                <ThemedText type="caption" themeColor="textSecondary">
                  No trip days yet.
                </ThemedText>
              ) : (
                <DayTimeline
                  days={itinerary}
                  selectedDay={dayNumber}
                  slot={slot}
                  disabled={saving}
                  onPickDay={pickDay}
                />
              )}
              {conflictReason && (
                <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                  {conflictReason}
                </ThemedText>
              )}
            </View>

            <View style={styles.section}>
              <ThemedText type="smallBold">1. Pick a day</ThemedText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}>
                {itinerary.map((day) => {
                  const checked = day.day === dayNumber;
                  return (
                    <Pressable
                      key={day.day}
                      accessibilityRole="button"
                      accessibilityLabel={`Day ${day.day}, ${day.date}`}
                      accessibilityState={{ selected: checked, disabled: saving }}
                      disabled={saving}
                      onPress={() => pickDay(day.day)}
                      style={({ pressed }) => [
                        styles.dayChip,
                        {
                          borderColor: checked ? theme.primary : theme.border,
                          backgroundColor: checked ? theme.primarySoft : theme.background,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText type="smallBold">Day {day.day}</ThemedText>
                      <ThemedText type="caption" themeColor="textSecondary">
                        {day.date}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {selectedDay ? (
              <View style={styles.section}>
                <ThemedText type="smallBold">2. Pick an open time on Day {selectedDay.day}</ThemedText>
                {dayStops.length === 0 ? (
                  <ThemedText type="caption" themeColor="textSecondary">
                    Nothing is scheduled on this day yet.
                  </ThemedText>
                ) : (
                  dayStops.map((stop) => (
                    <View key={stop.id} style={styles.stopRow}>
                      <ThemedText type="caption" themeColor="textSecondary" style={styles.stopTime}>
                        {stop.startTime} to {stop.endTime}
                      </ThemedText>
                      <ThemedText type="smallBold" style={styles.stopTitle}>
                        {stop.title}
                      </ThemedText>
                    </View>
                  ))
                )}
                <ThemedText type="caption" themeColor="textSecondary">
                  Open times between 08:00 and 22:00
                </ThemedText>
                {openSlots.length === 0 ? (
                  <ThemedText type="caption" themeColor="textSecondary">
                    No open time left on this day.
                  </ThemedText>
                ) : (
                  <View accessibilityRole="radiogroup" accessibilityLabel="Open time windows" style={styles.choiceList}>
                    {openSlots.map((option) => {
                      const checked = slot?.start === option.start && slot.end === option.end;
                      const label = `${clock(option.start)} to ${clock(option.end)}`;
                      return (
                        <Pressable
                          key={label}
                          accessibilityRole="radio"
                          accessibilityLabel={`${label} open`}
                          accessibilityState={{ checked, disabled: saving }}
                          disabled={saving}
                          onPress={() => pickSlot(option)}
                          style={({ pressed }) => [
                            styles.slotRow,
                            {
                              borderColor: checked ? theme.primary : theme.border,
                              backgroundColor: checked ? theme.primarySoft : theme.background,
                            },
                            pressed && styles.pressed,
                          ]}>
                          <ThemedText type="smallBold">{label} open</ThemedText>
                          {checked && <Icon name="check" size={18} color={theme.primary} />}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : (
              <ThemedText type="caption" themeColor="textSecondary">
                Choose a day to see its plan and open times.
              </ThemedText>
            )}

            <View style={styles.section}>
              <ThemedText type="smallBold">{selectedDay ? '3' : '2'}. Pick a question</ThemedText>
              <View accessibilityRole="radiogroup" accessibilityLabel="Question templates" style={styles.choiceList}>
                {TEMPLATES.map((template) => {
                  const checked = customQuestion === null && activeTemplateId === template.id;
                  return (
                    <Pressable
                      key={template.id}
                      accessibilityRole="radio"
                      accessibilityLabel={template.build(dayNumber, slot)}
                      accessibilityState={{ checked, disabled: saving }}
                      disabled={saving}
                      onPress={() => pickTemplate(template.id)}
                      style={({ pressed }) => [
                        styles.templateRow,
                        {
                          borderColor: checked ? theme.primary : theme.border,
                          backgroundColor: checked ? theme.primarySoft : theme.background,
                        },
                        pressed && styles.pressed,
                      ]}>
                      <ThemedText type="caption">{template.build(dayNumber, slot)}</ThemedText>
                    </Pressable>
                  );
                })}
              </View>
              <Field
                label="Question"
                hint="Built from the template, day and time. Edit it to write your own."
                value={question}
                onChangeText={(text) => {
                  setCustomQuestion(text);
                  setError(undefined);
                }}
                maxLength={160}
                multiline
                editable={!saving}
                placeholder="Pick a template or write a question"
                inputStyle={styles.questionInput}
              />
            </View>

            <ThemedText type="smallBold">
              Pick at least two places to compare. Voting closes in 3 days.
            </ThemedText>
            <ThemedText
              type="caption"
              themeColor="textSecondary"
              accessibilityLiveRegion="polite">
              {choices.length} selected
            </ThemedText>

            <Field
              label="Search places"
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              editable={!saving}
            />
            {atLimit && (
              <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
                You can compare up to {MAX_OPTIONS} places in one poll.
              </ThemedText>
            )}

            <View accessibilityRole="group" accessibilityLabel="Poll place choices" style={styles.choiceList}>
              {shownIdeas.length === 0 && (
                <ThemedText type="caption" themeColor="textSecondary">
                  No places match your search.
                </ThemedText>
              )}
              {shownIdeas.map((entry) => {
                const checked = choices.includes(entry.id);
                const disabled = saving || (!checked && atLimit);
                return (
                  <Pressable
                    key={entry.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`${entry.title}, ${entry.category}`}
                    accessibilityState={{ checked, disabled }}
                    disabled={disabled}
                    onPress={() => toggle(entry.id)}
                    style={({ pressed }) => [
                      styles.placeCard,
                      {
                        borderColor: checked ? theme.primary : theme.border,
                        backgroundColor: checked ? theme.primarySoft : theme.background,
                      },
                      disabled && !checked && styles.dimmed,
                      pressed && styles.pressed,
                    ]}>
                    <View style={styles.placeText}>
                      <ThemedText type="smallBold">{entry.title}</ThemedText>
                      <ThemedText type="caption" themeColor="textSecondary">
                        {entry.category}{entry.price ? ` · ${entry.price}` : ''}
                      </ThemedText>
                    </View>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: checked ? theme.primary : theme.border,
                          backgroundColor: checked ? theme.primary : 'transparent',
                        },
                      ]}>
                      {checked && <Icon name="check" size={16} color={theme.onPrimary} />}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {error && (
              <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}

            <Button
              label={saving ? 'Creating…' : 'Create poll'}
              icon="vote"
              disabled={!canSubmit}
              onPress={submit}
            />
            {submitReason && !saving && (
              <ThemedText type="caption" themeColor="textSecondary" style={styles.center}>
                {submitReason}
              </ThemedText>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

type DayTimelineProps = {
  days: ItineraryDay[];
  selectedDay: number | null;
  slot: OpenWindow | null;
  disabled: boolean;
  onPickDay: (day: number) => void;
};

/**
 * One row per trip day across 08:00 to 22:00. Stops are filled blocks, the chosen window is an
 * outlined block on the selected day. Tapping a row selects that day, the same as the day chips.
 */
function DayTimeline({ days, selectedDay, slot, disabled, onPickDay }: DayTimelineProps) {
  const theme = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const slotSpan = slot ? spanPercent(slot.start, slot.end) : null;

  return (
    <View>
      <View>
        {days.map((day) => {
          const checked = day.day === selectedDay;
          return (
            <Pressable
              key={day.day}
              accessibilityRole="button"
              accessibilityLabel={`Day ${day.day} timeline, ${day.items.length} stops`}
              accessibilityState={{ selected: checked, disabled }}
              disabled={disabled}
              onPress={() => onPickDay(day.day)}
              style={({ pressed }) => [styles.timelineRow, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.timelineLabel}>
                Day {day.day}
              </ThemedText>
              <View
                onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
                style={[
                  styles.track,
                  { backgroundColor: theme.surface, borderColor: checked ? theme.primary : theme.border },
                ]}>
                {day.items.map((stop) => {
                  const span = spanPercent(toMinutes(stop.startTime), toMinutes(stop.endTime));
                  if (!span) return null;
                  const showLabel = trackWidth > 0 && (span.width / 100) * trackWidth >= TIMELINE_LABEL_MIN_PX;
                  return (
                    <View
                      key={stop.id}
                      style={[
                        styles.stopBlock,
                        { backgroundColor: theme.primary, left: `${span.left}%`, width: `${span.width}%` },
                      ]}>
                      {showLabel && (
                        <ThemedText
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          themeColor="onPrimary"
                          style={styles.blockText}>
                          {stop.title}
                        </ThemedText>
                      )}
                    </View>
                  );
                })}
                {checked && slotSpan && (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.slotBlock,
                      { borderColor: theme.primary, left: `${slotSpan.left}%`, width: `${slotSpan.width}%` },
                    ]}
                  />
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.axis}>
        <View style={styles.axisRow}>
          <ThemedText type="caption" themeColor="textSecondary">
            {clock(DAY_START)}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {clock(DAY_END)}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

function toMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** Left edge and width, in percent of the 08:00 to 22:00 span. Null when nothing falls inside it. */
function spanPercent(start: number, end: number) {
  const from = Math.max(start, DAY_START);
  const to = Math.min(end, DAY_END);
  if (to <= from) return null;
  const span = DAY_END - DAY_START;
  return { left: ((from - DAY_START) / span) * 100, width: ((to - from) / span) * 100 };
}

/** A stop overlaps a window when they share time. Stops with no length never conflict. */
function overlapsSlot(stop: { startTime: string; endTime: string }, slot: OpenWindow) {
  const start = toMinutes(stop.startTime);
  const end = toMinutes(stop.endTime);
  return end > start && start < slot.end && slot.start < end;
}

/** Minutes after midnight as "HH:MM". */
function clock(total: number) {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Minutes after midnight as "HH:MM:00", the form the poll slot is saved in. */
function clockSeconds(total: number) {
  return `${clock(total)}:00`;
}

/**
 * Open windows for a day. Gaps between stops, clipped to 08:00 to 22:00, are snapped inward to
 * 30-minute marks and split into windows of at most one hour. Gaps shorter than 30 minutes are dropped.
 */
function openWindows(stops: { startTime: string; endTime: string }[]): OpenWindow[] {
  const busy = stops
    .map((stop) => ({ start: toMinutes(stop.startTime), end: toMinutes(stop.endTime) }))
    .filter((stop) => stop.end > stop.start)
    .sort((a, b) => a.start - b.start);
  const windows: OpenWindow[] = [];
  const addGap = (from: number, to: number) => {
    const first = Math.ceil(from / SLOT) * SLOT;
    const last = Math.floor(to / SLOT) * SLOT;
    for (let start = first; start + SLOT <= last; start += MAX_WINDOW) {
      windows.push({ start, end: Math.min(start + MAX_WINDOW, last) });
    }
  };

  let cursor = DAY_START;
  for (const stop of busy) {
    if (stop.start > cursor) addGap(cursor, Math.min(stop.start, DAY_END));
    cursor = Math.max(cursor, stop.end);
  }
  if (cursor < DAY_END) addGap(cursor, DAY_END);
  return windows;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  sheet: {
    // Keep the sheet phone-sized on wide screens, centred at the bottom.
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '85%',
    borderTopLeftRadius: Radius.medium,
    borderTopRightRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.five,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  body: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  chipRow: {
    gap: Spacing.two,
  },
  dayChip: {
    minHeight: 52,
    minWidth: 96,
    borderWidth: 2,
    borderRadius: Radius.small,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  stopRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  stopTime: {
    width: 128,
  },
  stopTitle: {
    flex: 1,
  },
  slotRow: {
    minHeight: 44,
    borderWidth: 2,
    borderRadius: Radius.small,
    paddingHorizontal: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  templateRow: {
    minHeight: 44,
    borderWidth: 2,
    borderRadius: Radius.small,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    justifyContent: 'center',
  },
  questionInput: {
    minHeight: 76,
    textAlignVertical: 'top',
  },
  choiceList: {
    gap: Spacing.two,
  },
  placeCard: {
    minHeight: 64,
    width: '100%',
    borderWidth: 2,
    borderRadius: Radius.small,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  placeText: {
    flex: 1,
    gap: Spacing.half,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderWidth: 2,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  timelineLabel: {
    width: TIMELINE_LABEL_WIDTH,
  },
  track: {
    flex: 1,
    height: TIMELINE_BAR,
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  stopBlock: {
    position: 'absolute',
    top: 5,
    bottom: 5,
    borderRadius: 4,
    paddingHorizontal: 4,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  blockText: {
    fontSize: 11,
    lineHeight: 14,
  },
  slotBlock: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderWidth: 2,
    borderRadius: 6,
  },
  axis: {
    paddingLeft: TIMELINE_LABEL_WIDTH + Spacing.two,
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  pressed: {
    opacity: 0.7,
  },
  dimmed: {
    opacity: 0.45,
  },
  center: {
    textAlign: 'center',
  },
});
