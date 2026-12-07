import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CATEGORY_ICON, Icon } from '@/components/icon';
import { PageTransition } from '@/components/page-transition';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { errorMessage, useTrip } from '@/context/trip-context';
import {
  IDEA_CATEGORIES,
  type IdeaCategory,
  SUGGEST_TAG_CATEGORY,
} from '@/data/trip';
import { useTheme } from '@/hooks/use-theme';
import {
  findPlaceCoordinates,
  getLocalPlaceSuggestions,
  getPartnerSuggestions,
  searchPlaces,
  type PartnerPlace,
  type PlaceSearchResult,
} from '@/lib/place-search';
import { fetchPartnerPlaces, recordPartnerEvent } from '@/lib/trip-api';

const NOTE_LIMIT = 280;
const CURRENCY_SYMBOL = /^[¥$€£]\s*|\s*[¥$€£]$/g;

/** Empty is allowed (cost is optional). Otherwise the amount must be a non-negative number. */
function isValidCost(text: string) {
  const amount = text.trim().replace(CURRENCY_SYMBOL, '').replace(/,/g, '').trim();
  return amount === '' || /^\d+(\.\d+)?$/.test(amount);
}

const DRAFT_KEY = 'travelwise.suggestDraft.v1';

type Draft = { name?: string; address?: string; category?: IdeaCategory; cost?: string; note?: string };

function readDraft(): Draft | undefined {
  if (Platform.OS !== 'web') return undefined;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    const parsed = raw ? JSON.parse(raw) : undefined;
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function clearDraft() {
  if (Platform.OS !== 'web') return;
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Drafts are a convenience only.
  }
}

/** True when the result's address text never mentions the trip destination's first word. */
function looksOutsideDestination(place: PlaceSearchResult, destination: string) {
  const first = destination.split(/[\s,&]/).find(Boolean)?.toLowerCase();
  if (!first || place.source !== 'openstreetmap' || !place.address) return false;
  return !place.address.toLowerCase().includes(first);
}

const normalizeName = (text: string) => text.trim().toLowerCase();

export default function SuggestScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { addIdea, ideas, trip, me, isOrganizer } = useTrip();
  // Web only: an unsaved draft survives a reload (read once, before the first render).
  const [draft] = useState(readDraft);
  const [query, setQuery] = useState(draft?.name ?? '');
  const [category, setCategory] = useState<IdeaCategory | undefined>(
    draft?.category && IDEA_CATEGORIES.includes(draft.category) ? draft.category : undefined
  );
  const [address, setAddress] = useState(draft?.address ?? '');
  const [cost, setCost] = useState(draft?.cost ?? '');
  const [selectedPlace, setSelectedPlace] = useState<PlaceSearchResult>();
  const [remoteResults, setRemoteResults] = useState<PlaceSearchResult[]>([]);
  const [partners, setPartners] = useState<PartnerPlace[]>([]);
  // Partner ids already counted as impressions on this screen, so re-renders do not double count.
  const shownPartners = useRef(new Set<string>());
  const [searchStatus, setSearchStatus] = useState<'idle' | 'searching' | 'done' | 'unavailable'>('idle');
  const saved = useRef(false);
  const edited = useRef({
    address: !!draft?.address,
    cost: !!draft?.cost,
    category: !!draft?.category,
  });
  const [note, setNote] = useState((draft?.note ?? '').slice(0, NOTE_LIMIT));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicateName, setDuplicateName] = useState<string>();
  const costValid = isValidCost(cost);
  useEffect(() => {
    if (Platform.OS !== 'web' || saved.current) return;
    try {
      const empty = !query && !address && !category && !cost && !note;
      if (empty) window.sessionStorage.removeItem(DRAFT_KEY);
      else window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ name: query, address, category, cost, note }));
    } catch {
      // Drafts are a convenience only.
    }
  }, [query, address, category, cost, note]);

  const title = query.trim();
  const localResults = selectedPlace ? [] : getLocalPlaceSuggestions(title, trip.destination);
  const sponsored = selectedPlace ? [] : getPartnerSuggestions(title, trip.destination, partners);
  const suggestions = [...sponsored, ...localResults, ...remoteResults.filter((result) =>
    !localResults.some((local) => local.id === result.id ||
      (local.name.toLowerCase() === result.name.toLowerCase() && local.address.toLowerCase() === result.address.toLowerCase()))
  )].slice(0, 8);
  const tripTag = `${trip.destination.split(/[\s,&]/)[0].toUpperCase()} '${trip.endDate.slice(2, 4)}`;
  const topInset = Platform.OS === 'ios' ? Spacing.four : insets.top + Spacing.three;

  useEffect(() => {
    if (title.length < 2 || selectedPlace) return;
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      deadline = setTimeout(() => {
        controller.abort();
        setSearchStatus('unavailable');
      }, 6000);
      searchPlaces(title, trip.destination, { signal: controller.signal })
        .then((results) => {
          if (!controller.signal.aborted) {
            setRemoteResults(results);
            setSearchStatus('done');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchStatus('unavailable');
        })
        .finally(() => clearTimeout(deadline));
    }, 700);
    return () => {
      clearTimeout(timer);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [title, trip.destination, selectedPlace]);

  useEffect(() => {
    let active = true;
    // Sponsored listings are best-effort: if they fail to load, the search works without them.
    fetchPartnerPlaces()
      .then((rows) => { if (active) setPartners(rows); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const sponsoredKey = sponsored.map((result) => result.id).join(',');
  useEffect(() => {
    if (!sponsoredKey) return;
    for (const id of sponsoredKey.split(',')) {
      if (shownPartners.current.has(id)) continue;
      shownPartners.current.add(id);
      recordPartnerEvent(id, 'impression').catch(() => undefined);
    }
  }, [sponsoredKey]);

  // Drops the picked result (and the fields it filled in) so the user can pick again or type.
  const clearPick = () => {
    setSelectedPlace(undefined);
    if (!edited.current.address) setAddress('');
    if (!edited.current.cost) setCost('');
    if (!edited.current.category) setCategory(undefined);
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    setRemoteResults([]);
    setDuplicateName(undefined);
    setSearchStatus(value.trim().length >= 2 ? 'searching' : 'idle');
    if (selectedPlace) clearPick();
  };

  const selectPlace = (place: PlaceSearchResult) => {
    // The name field takes the picked place's name; the user can still edit it afterwards.
    setSelectedPlace(place);
    if (place.source === 'partner') recordPartnerEvent(place.id, 'selection').catch(() => undefined);
    setQuery(place.name);
    setRemoteResults([]);
    setSearchStatus('idle');
    setDuplicateName(undefined);
    if (!edited.current.address) setAddress(place.address);
    if (!edited.current.cost) setCost(place.price && isValidCost(place.price) ? place.price : '');
    if (!edited.current.category && place.tag) setCategory(SUGGEST_TAG_CATEGORY[place.tag]);
  };

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/ideas');
  };

  const cancel = () => {
    const hasDraft = !!(query.trim() || address.trim() || category || cost.trim() || note.trim());
    const discard = () => {
      saved.current = true;
      clearDraft();
      leave();
    };
    if (!hasDraft) return discard();
    if (Platform.OS === 'web') {
      if (window.confirm('Discard this place? What you entered will be lost.')) discard();
    } else {
      Alert.alert('Discard this place?', 'What you entered will be lost.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: discard },
      ]);
    }
  };

  const addressReady = address.trim().length > 0;
  // The first missing item is named under the button. The button stays disabled until all are set.
  const missingItem = !title
    ? 'Name the place to enable Save place.'
    : !addressReady
      ? 'Add the address to enable Save place.'
      : !category
        ? 'Choose a category to enable Save place.'
        : !costValid
          ? 'Enter the cost as a number to enable Save place.'
          : undefined;

  const save = async (allowDuplicate: boolean) => {
    if (missingItem || !category || saving) return;
    if (!allowDuplicate) {
      const existing = ideas.find((idea) => normalizeName(idea.title) === normalizeName(title));
      if (existing) {
        setDuplicateName(existing.title);
        return;
      }
    }
    setDuplicateName(undefined);
    setSaving(true);
    setError(undefined);
    try {
      // Use the picked place's coordinates when they still match the address. Otherwise look the
      // place up first (bounded by a short timeout); a miss still saves the idea without a pin.
      const coordinates = selectedPlace?.coordinates && address.trim() === selectedPlace.address.trim()
        ? selectedPlace.coordinates
        : await findPlaceCoordinates(title, address, trip.destination);
      await addIdea({
        title,
        category,
        address: address.trim(),
        price: cost.trim(),
        description: note.trim(),
        coordinates,
      });
      saved.current = true;
      clearDraft();
      router.dismissTo('/ideas');
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
  };

  return (
    <PageTransition
      enabled={Platform.OS === 'web'}
      style={[styles.root, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { paddingTop: topInset }]}>
        <ThemedText type="heading" accessibilityRole="header">
          Add a place
        </ThemedText>
        <Badge label={tripTag} tone="warning" style={styles.headerBadge} />
        <View style={styles.flex} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={cancel}
          style={({ pressed }) => [
            styles.close,
            { backgroundColor: theme.backgroundSelected },
            pressed && styles.pressed,
          ]}>
          <Icon name="close" size={12} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}>
        <View style={styles.inner}>
          <View style={styles.field}>
            <ThemedText type="caption" style={styles.bold}>
              Place Name or Location
            </ThemedText>
            <View
              style={[
                styles.input,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}>
              <Icon name="pin" size={14} color={theme.primary} />
              <TextInput
                accessibilityLabel="Place name or location"
                value={query}
                onChangeText={changeQuery}
                maxLength={120}
                placeholder="Search for a place"
                placeholderTextColor={theme.textSecondary}
                autoCorrect={false}
                clearButtonMode="while-editing"
                style={[styles.inputText, { color: theme.text }]}
              />
            </View>
            {selectedPlace && (
              <View style={styles.found}>
                <ThemedText type="caption" themeColor="textSecondary" style={styles.foundText}>
                  Found: {selectedPlace.name}, {selectedPlace.address}
                </ThemedText>
                {looksOutsideDestination(selectedPlace, trip.destination) && (
                  <ThemedText type="caption" themeColor="warning" style={styles.foundWarning}>
                    This place may not be in {trip.destination}. Check the address.
                  </ThemedText>
                )}
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel="Use a different place"
                  hitSlop={8}
                  onPress={clearPick}
                  style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}>
                  <ThemedText type="caption" style={[styles.bold, { color: theme.primary }]}>
                    Use a different place
                  </ThemedText>
                </Pressable>
              </View>
            )}
            {!selectedPlace && (suggestions.length > 0 || !!title) && (
              <View style={styles.suggestions}>
                {!title && (
                  <ThemedText type="caption" themeColor="textSecondary">Suggested places</ThemedText>
                )}
                {suggestions.map((result) => (
                  <Pressable
                    key={`${result.source}-${result.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${result.name}, ${result.address}`}
                    onPress={() => selectPlace(result)}
                    style={({ pressed }) => [styles.suggestion, { borderColor: theme.border }, pressed && styles.pressed]}>
                    <ThemedText type="smallBold">{result.name}</ThemedText>
                    {result.source === 'partner' && (
                      <ThemedText type="caption" themeColor="textSecondary" style={styles.bold}>Sponsored</ThemedText>
                    )}
                    {!!result.address && <ThemedText type="caption" themeColor="textSecondary">{result.address}</ThemedText>}
                    {looksOutsideDestination(result, trip.destination) && (
                      <ThemedText type="caption" themeColor="warning">
                        This place may not be in {trip.destination}. Check the address.
                      </ThemedText>
                    )}
                  </Pressable>
                ))}
                {!!title && (
                  <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
                    {searchStatus === 'searching' ? 'Searching…' : searchStatus === 'unavailable'
                      ? 'Online search unavailable. You can enter a place manually.'
                      : searchStatus === 'done' && !suggestions.length
                        ? 'No matches. You can enter a place manually.'
                        : searchStatus === 'idle' ? 'Type at least two characters to search.' : 'Location data © OpenStreetMap contributors.'}
                  </ThemedText>
                )}
              </View>
            )}
          </View>

          <View style={styles.field}>
            <ThemedText type="caption" style={styles.bold}>Street address</ThemedText>
            <View
              style={[
                styles.input,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}>
              <Icon name="pin" size={14} color={theme.primary} />
              <TextInput
                accessibilityLabel="Street address"
                value={address}
                onChangeText={(value) => { edited.current.address = true; setAddress(value); }}
                placeholder="Add the place address"
                placeholderTextColor={theme.textSecondary}
                autoCorrect={false}
                style={[styles.inputText, { color: theme.text }]}
              />
            </View>
            {!addressReady && (
              <ThemedText type="caption" themeColor="warning">
                Add the address so this place can be shown on the map.
              </ThemedText>
            )}
            {selectedPlace && (
              <ThemedText type="caption" themeColor="textSecondary">
                {selectedPlace.source === 'openstreetmap'
                  ? 'Location data © OpenStreetMap contributors'
                  : selectedPlace.source === 'partner' ? 'Sponsored listing' : 'Saved place'}
              </ThemedText>
            )}
          </View>

          <View style={styles.field}>
            <ThemedText type="caption" style={styles.bold}>
              Category Tag
            </ThemedText>
            <View style={styles.tags}>
              {IDEA_CATEGORIES.map((item) => {
                const selected = item === category;
                const color = selected ? theme.onPrimary : theme.text;
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => { edited.current.category = true; setCategory(item); }}
                    style={[
                      styles.tag,
                      {
                        backgroundColor: selected ? theme.primary : theme.surface,
                        borderColor: selected ? theme.primary : theme.border,
                      },
                    ]}>
                    <Icon name={CATEGORY_ICON[item]} size={16} color={color} />
                    <ThemedText type="caption" style={[styles.bold, { color }]} numberOfLines={1}>
                      {item}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            {!category && (
              <ThemedText type="caption" themeColor="textSecondary">
                Choose a category so this idea appears in the right filter.
              </ThemedText>
            )}
          </View>

          <View style={styles.field}>
            <ThemedText type="caption" style={styles.bold}>Estimated cost (optional)</ThemedText>
            <View
              style={[
                styles.input,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}>
              <TextInput
                accessibilityLabel="Estimated cost"
                value={cost}
                onChangeText={(value) => { edited.current.cost = true; setCost(value); }}
                placeholder="Cost, for example 20"
                placeholderTextColor={theme.textSecondary}
                style={[styles.inputText, { color: theme.text }]}
              />
            </View>
            {!costValid && (
              <ThemedText type="caption" themeColor="warning">
                Enter the cost as a number, for example 20.
              </ThemedText>
            )}
          </View>

          <View style={styles.field}>
            <ThemedText type="caption" style={styles.bold}>
              Why do you recommend this?
            </ThemedText>
            <View
              style={[
                styles.noteBox,
                { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              ]}>
              <View style={styles.inline}>
                <Avatar member={me} size={18} />
                <ThemedText type="caption" style={styles.bold}>
                  {me.name}
                  {isOrganizer ? ' (Organizer)' : ''}
                </ThemedText>
              </View>
              <TextInput
                accessibilityLabel="Recommendation note"
                value={note}
                onChangeText={setNote}
                maxLength={NOTE_LIMIT}
                multiline
                placeholder="Tell the group what makes this worth a stop."
                placeholderTextColor={theme.textSecondary}
                style={[styles.noteInput, { color: theme.text }]}
              />
              <ThemedText type="mono" themeColor="textSecondary" style={styles.counter}>
                {note.length}/{NOTE_LIMIT}
              </ThemedText>
            </View>
          </View>
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: theme.surface,
            borderTopColor: theme.border,
            paddingBottom: insets.bottom + Spacing.three - 4,
          },
        ]}>
        {error && (
          <ThemedText type="caption" themeColor="warning" style={styles.footerError}>
            {error}
          </ThemedText>
        )}
        {!duplicateName && !saving && missingItem && (
          <ThemedText type="caption" themeColor="textSecondary" style={styles.footerError}>
            {missingItem}
          </ThemedText>
        )}
        {duplicateName ? (
          <>
            <ThemedText type="caption" themeColor="warning" style={styles.footerError}>
              {`Already suggested: ${duplicateName}.`}
            </ThemedText>
            <View style={styles.footerInner}>
              <Button
                label="View existing"
                variant="secondary"
                onPress={leave}
                style={styles.cancel}
              />
              <Button
                label="Add anyway"
                icon="plusCircle"
                disabled={saving}
                onPress={() => save(true)}
                style={styles.submit}
              />
            </View>
          </>
        ) : (
          <View style={styles.footerInner}>
            <Button
              label="Cancel"
              variant="secondary"
              onPress={cancel}
              style={styles.cancel}
            />
            <Button
              label={saving ? 'Saving…' : 'Save place'}
              icon="plusCircle"
              disabled={!!missingItem || saving}
              onPress={() => save(false)}
              style={styles.submit}
            />
          </View>
        )}
      </View>
    </PageTransition>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  counter: { alignSelf: 'flex-end' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  headerBadge: {
    alignSelf: 'center',
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.two,
  },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    minHeight: 48,
    borderRadius: Radius.small + 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  inputText: {
    flex: 1,
    fontSize: 15,
    paddingVertical: Spacing.two,
  },
  suggestions: { gap: Spacing.one },
  suggestion: {
    minHeight: 44,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.one,
  },
  found: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: Spacing.two,
  },
  foundText: { flexShrink: 1 },
  foundWarning: { width: '100%' },
  linkButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  tag: {
    flexGrow: 1,
    flexBasis: '30%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    minHeight: 56,
    paddingHorizontal: Spacing.one,
    borderRadius: Radius.small + 2,
    borderWidth: 1,
  },
  noteBox: {
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noteInput: {
    minHeight: 72,
    fontSize: 14,
    lineHeight: 20,
    padding: 0,
    textAlignVertical: 'top',
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three - 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  footerError: {
    width: '100%',
    maxWidth: MaxContentWidth,
    marginBottom: Spacing.two,
  },
  footerInner: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  cancel: {
    flex: 1,
  },
  submit: {
    flex: 2,
  },
});
