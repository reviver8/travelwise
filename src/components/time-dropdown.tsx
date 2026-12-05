import { Host, Picker } from '@expo/ui';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { formatTime } from '@/data/trip';

export const TIME_SLOTS = Array.from({ length: 49 }, (_, index) => {
  const hour = String(Math.floor(index / 2)).padStart(2, '0');
  const value = `${hour}:${index % 2 ? '30' : '00'}`;
  return { value, label: index === 48 ? 'Midnight' : formatTime(value) };
});
export const START_TIMES = TIME_SLOTS.slice(0, -1);

export function TimeDropdown({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: typeof TIME_SLOTS;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.field}>
      <ThemedText type="caption" themeColor="textSecondary">{label}</ThemedText>
      <View style={styles.select}>
      <Host matchContents={{ vertical: true }}>
        <Picker
          accessibilityLabel={label}
          selectedValue={value}
          onValueChange={onChange}
          enabled={!disabled}>
          <Picker.Item label="Select time" value="" />
          {options.map((option) => (
            <Picker.Item key={option.value} label={option.label} value={option.value} />
          ))}
        </Picker>
      </Host>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flex: 1, gap: Spacing.one },
  select: { minHeight: 44, justifyContent: 'center' },
});
