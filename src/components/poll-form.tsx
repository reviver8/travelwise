import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage } from '@/context/trip-context';
import type { Idea } from '@/data/trip';
import { useTheme } from '@/hooks/use-theme';

const MAX_OPTIONS = 8;
const MIN_OPTIONS = 2;

type PollFormProps = {
  /** The idea the poll starts from. It is preselected and named in the suggested question. */
  idea: Idea;
  /** Ideas that can still join a poll. Should include `idea`. */
  ideas: Idea[];
  onClose: () => void;
  onCreate: (question: string, ideaIds: string[]) => Promise<string>;
  onCreated: (pollId: string) => void;
};

/**
 * Bottom sheet for starting a poll from an idea. Options are picked from large
 * place cards, never typed. Nothing is saved until the "Create Poll" button is pressed.
 */
export function PollForm({ idea, ideas, onClose, onCreate, onCreated }: PollFormProps) {
  const theme = useTheme();
  const [question, setQuestion] = useState(`Should we add ${idea.title}?`);
  const [selected, setSelected] = useState<string[]>([idea.id]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  // Only the first 8 eligible ideas can be compared. The starting idea always stays visible.
  const firstIdeas = ideas.slice(0, MAX_OPTIONS);
  const shownIdeas = firstIdeas.some((entry) => entry.id === idea.id)
    ? firstIdeas
    : [idea, ...firstIdeas.slice(0, MAX_OPTIONS - 1)];
  const hasMoreIdeas = ideas.length > MAX_OPTIONS;
  const shownIds = new Set(shownIdeas.map((entry) => entry.id));
  const choices = selected.filter((id) => shownIds.has(id));

  const trimmed = question.trim();
  const needsQuestion = !trimmed;
  const needsMore = choices.length < MIN_OPTIONS;
  const canSubmit = !needsQuestion && !needsMore && !saving;
  const submitReason = needsQuestion
    ? 'Add a question to continue.'
    : choices.length === 0
      ? 'Pick at least two places to continue.'
      : needsMore
        ? 'Pick one more place to continue.'
        : undefined;

  const toggle = (id: string) => {
    setError(undefined);
    setSelected((current) => {
      const active = current.filter((entry) => shownIds.has(entry));
      if (active.includes(id)) return active.filter((entry) => entry !== id);
      return active.length < MAX_OPTIONS ? [...active, id] : active;
    });
  };

  const submit = async () => {
    if (saving) return;
    if (!trimmed) {
      setError('Add a question so the group knows what they are voting on.');
      return;
    }
    if (choices.length < MIN_OPTIONS) {
      setError('Choose at least two ideas to compare.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const pollId = await onCreate(trimmed, choices);
      onCreated(pollId);
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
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
            <ThemedText type="heading">Start a poll</ThemedText>
            <Button label="Cancel" size="small" variant="outline" disabled={saving} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Field
              label="Question (optional)"
              hint="Pre-filled from this idea. Edit it or keep it."
              value={question}
              onChangeText={(text) => {
                setQuestion(text);
                setError(undefined);
              }}
              maxLength={160}
              multiline
              editable={!saving}
              placeholder="Should we add this idea?"
              inputStyle={styles.questionInput}
            />

            <ThemedText type="smallBold">
              Pick at least two places to compare. Voting closes in 3 days.
            </ThemedText>
            <ThemedText
              type="caption"
              themeColor="textSecondary"
              accessibilityLiveRegion="polite">
              {choices.length} selected
            </ThemedText>

            <View accessibilityRole="group" accessibilityLabel="Poll place choices" style={styles.choiceList}>
              {shownIdeas.map((entry) => {
                const checked = choices.includes(entry.id);
                const disabled = saving || (!checked && choices.length >= MAX_OPTIONS);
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

            {hasMoreIdeas && (
              <ThemedText type="caption" themeColor="textSecondary">
                Only the first {MAX_OPTIONS} places can be compared in one poll.
              </ThemedText>
            )}

            {error && (
              <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}

            <Button
              label={saving ? 'Creating…' : 'Create Poll'}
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
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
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
  pressed: {
    opacity: 0.7,
  },
  center: {
    textAlign: 'center',
  },
});
