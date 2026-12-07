import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useState } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { OfflineBanner } from '@/components/offline-banner';
import { StatusOverlay } from '@/components/status-overlay';
import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { TripProvider, useTripState } from '@/context/trip-context';
import { isSupabaseConfigured } from '@/lib/supabase';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = Colors[scheme];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <ThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: colors.primary,
          background: colors.background,
          card: colors.surface,
          text: colors.text,
          border: colors.border,
        },
      }}>
      <AuthProvider>
        <AnimatedSplashOverlay />
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}

function RootNavigator() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  // Keyed so trip state resets when a different user signs in or out.
  return (
    <TripProvider key={userId ?? 'signed-out'} userId={userId}>
      <AppStack />
    </TripProvider>
  );
}

function AppStack() {
  const { loading: authLoading, signOut } = useAuth();
  const { status, error, refresh } = useTripState();
  const signedIn = status !== 'signed-out';
  const hasTrip = status === 'ready';

  // Mount the navigator only after the first load. Mounting while the trip is loading makes the
  // router pick a fallback screen and drop the URL, so deep links such as /itinerary reset to Overview.
  const [booted, setBooted] = useState(false);
  if (!booted && !authLoading && status !== 'loading') setBooted(true);

  return (
    <>
      <OfflineBanner onReconnect={() => { if (status === 'ready') void refresh(); }} />
      {booted ? (
      <Stack screenOptions={{ headerShown: false }}>
        {/* Explicit redirects: without them, a guard flip can fall back to the unguarded /join screen. */}
        <Stack.Protected guard={hasTrip} redirectTo={signedIn ? '/welcome' : '/sign-in'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="suggest"
            options={{
              // A native sheet on iOS; a regular modal elsewhere.
              presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
              sheetGrabberVisible: true,
              sheetCornerRadius: 24,
            }}
          />
        </Stack.Protected>
        {/* Without a trip, the first-run welcome screen is the landing route. */}
        <Stack.Protected guard={signedIn && !hasTrip} redirectTo={hasTrip ? '/' : '/sign-in'}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        {/* Signed-in users can create another trip or browse their trips at any time. */}
        <Stack.Protected guard={signedIn} redirectTo="/sign-in">
          <Stack.Screen name="new-trip" />
          <Stack.Screen name="trips" />
          <Stack.Screen name="plan" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo={hasTrip ? '/' : '/welcome'}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Screen name="operations" />
        <Stack.Screen name="join" />
      </Stack>
      ) : null}

      {!isSupabaseConfigured ? (
        <StatusOverlay
          title="Connect Supabase"
          message="Copy .env.example to .env.local, add your project URL and publishable key, then restart the dev server."
        />
      ) : authLoading || status === 'loading' ? (
        <StatusOverlay loading />
      ) : status === 'error' ? (
        <StatusOverlay
          title="Couldn't load your trip"
          message={error}
          actions={[
            { label: 'Try Again', onPress: refresh },
            { label: 'Sign Out', onPress: () => signOut().catch(() => {}), secondary: true },
          ]}
        />
      ) : null}
    </>
  );
}
