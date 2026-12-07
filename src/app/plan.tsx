import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Radius, Spacing } from '@/constants/theme';
import { errorMessage } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';
import { fetchPlanStatus, setPlanStatus, type PlanStatus } from '@/lib/trip-api';

/**
 * Shows the signed-in user's plan and lets them switch it. There is no billing yet, so upgrading
 * takes effect immediately. Trips the user already organizes are kept on either plan.
 */
export default function PlanScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [plan, setPlan] = useState<PlanStatus>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    fetchPlanStatus()
      .then((status) => {
        if (active) setPlan(status);
      })
      .catch((caught) => {
        if (active) setError(errorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, []);

  const change = async (isPremium: boolean) => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      setPlan(await setPlanStatus(isPremium));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const premium = plan?.isPremium ?? false;

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: theme.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + Spacing.four, paddingBottom: insets.bottom + Spacing.four },
      ]}>
      <View style={styles.inner}>
        <View style={styles.headerRow}>
          <ThemedText type="heading" accessibilityRole="header" style={styles.flex}>
            Your plan
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={goBack}
            hitSlop={8}
            style={({ pressed }) => [styles.minTarget, pressed && styles.pressed]}>
            <ThemedText type="caption" themeColor="primary" style={styles.bold}>
              Back
            </ThemedText>
          </Pressable>
        </View>

        {!plan && !error && <ActivityIndicator color={theme.primary} />}

        {plan && (
          <Card style={styles.card}>
            <ThemedText type="smallBold">{premium ? 'Premium plan' : 'Free plan'}</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              {premium
                ? 'Organize as many trips as you like.'
                : 'Organize one trip. Premium removes the limit.'}
            </ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              You organize {plan.organizedTrips} {plan.organizedTrips === 1 ? 'trip' : 'trips'}
              {premium ? '' : ` of ${plan.freeTripLimit} on the free plan`}.
            </ThemedText>
          </Card>
        )}

        {plan && !premium && (
          <Button
            label={saving ? 'Upgrading…' : 'Upgrade to Premium'}
            disabled={saving}
            onPress={() => change(true)}
          />
        )}
        {plan && premium && (
          <Button
            label={saving ? 'Switching…' : 'Switch to Free'}
            variant="outline"
            disabled={saving}
            onPress={() => change(false)}
          />
        )}
        {plan && (
          <ThemedText type="caption" themeColor="textSecondary">
            Billing isn’t connected yet, so a plan change takes effect right away. Your trips are kept
            either way.
          </ThemedText>
        )}

        {error && (
          <ThemedText type="caption" themeColor="warning" accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 420,
    gap: Spacing.two,
  },
  card: {
    gap: Spacing.two,
    borderRadius: Radius.large,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  bold: {
    fontWeight: 700,
  },
  minTarget: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
