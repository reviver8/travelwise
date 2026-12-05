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
 * Bottom sheet for starting a poll from an idea. Nothing is saved until the
 * "Create Poll" button is pressed.
 */
export function PollForm({ idea, ideas, onClose, onCreate, onCreated }: PollFormProps) {
  const theme = useTheme();
  const [question, setQuestion] = useState(`Should we add ${idea.title}?`);
  const [selected, setSelected] = useState<string[]>([idea.id]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const eligibleIds = new Set(ideas.map((entry) => entry.id));
  const choices = selected.filter((id) => eligibleIds.has(id));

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
    const trimmed = question.trim();
    if (!trimmed) {
      setError('Add a question so the group knows what they are voting on.');
      return;
    }
    if (choices.length < 2) {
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
              label="Poll question"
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
            <ThemedText type="smallBold">Choose 2–8 ideas to compare</ThemedText>
            <View accessibilityRole="group" accessibilityLabel="Poll idea choices" style={styles.choiceList}>
              {ideas.map((entry) => {
                const checked = choices.includes(entry.id);
                const disabled = saving || (!checked && choices.length >= MAX_OPTIONS);
                return (
                  <Pressable
                    key={entry.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked, disabled }}
                    disabled={disabled}
                    onPress={() => toggle(entry.id)}
                    style={[
                      styles.ideaChoice,
                      {
                        borderColor: checked ? theme.primary : theme.border,
                        backgroundColor: checked ? theme.primarySoft : theme.background,
                      },
                    ]}>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: checked ? theme.primary : theme.border,
                          backgroundColor: checked ? theme.primary : 'transparent',
                        },
                      ]}>
                      {checked && <Icon name="check" size={12} color={theme.onPrimary} />}
                    </View>
                    <View style={styles.ideaChoiceText}>
                      <ThemedText type="smallBold">{entry.title}</ThemedText>
                      <ThemedText type="caption" themeColor="textSecondary">
                        {entry.category}{entry.price ? ` · ${entry.price}` : ''}
                      </ThemedText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <ThemedText type="caption" themeColor="textSecondary">
              {choices.length} selected · Voting closes in 3 days
            </ThemedText>
            {error && (
              <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
                {error}
              </ThemedText>
            )}
            <Button
              label={saving ? 'Creating…' : 'Create Poll'}
              icon="vote"
              disabled={saving}
              onPress={submit}
            />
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
    gap: Spacing.one,
  },
  ideaChoice: {
    minHeight: 56,
    borderWidth: 1,
    borderRadius: Radius.small,
    padding: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 2,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ideaChoiceText: {
    flex: 1,
    gap: Spacing.half,
  },
});
