import { type Href, router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { PageTransition } from '@/components/page-transition';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Segmented } from '@/components/ui/segmented';
import { Radius, Spacing } from '@/constants/theme';
import { MIN_PASSWORD_LENGTH, useAuth } from '@/context/auth-context';
import { errorMessage } from '@/context/trip-context';
import { useTheme } from '@/hooks/use-theme';

type Mode = 'sign-in' | 'sign-up';

type AccountFormProps = {
  description: string;
  /** Route to return to after a successful sign-up, such as an invite link. */
  returnTo?: Href;
  /** Called once a sign-up succeeds, before the session moves the app on. */
  onSignedUp?: () => void;
  /** Which tab opens first. Defaults to sign-in. */
  initialMode?: Mode;
  /** Shown above the form card, such as an invited trip's details. */
  header?: ReactNode;
};

export function AccountForm({ description, returnTo, onSignedUp, initialMode = 'sign-in', header }: AccountFormProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [emailTaken, setEmailTaken] = useState(false);
  const [emailBlurred, setEmailBlurred] = useState(false);

  const isSignUp = mode === 'sign-up';
  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const passwordValid = password.length >= MIN_PASSWORD_LENGTH;
  const nameValid = !isSignUp || name.trim().length > 0;
  const canSubmit = emailValid && passwordValid && nameValid && !busy;
  const showEmailError = emailBlurred && email.trim().length > 0 && !emailValid;

  // Tells the user what is missing while the submit button is disabled.
  const missingHint = !nameValid
    ? 'Enter your name to create an account'
    : !emailValid && !passwordValid
      ? `Enter a valid email and a password of at least ${MIN_PASSWORD_LENGTH} characters`
      : !emailValid
        ? 'Enter a valid email to continue'
        : !passwordValid
          ? `Enter a password of at least ${MIN_PASSWORD_LENGTH} characters`
          : undefined;

  const switchMode = (next: Mode) => {
    setMode(next);
    setPassword('');
    setError(undefined);
    setEmailTaken(false);
  };

  // On success the auth listener updates the session and the router moves on.
  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(undefined);
    setEmailTaken(false);
    try {
      if (isSignUp) {
        await signUp(name, email, password);
        onSignedUp?.();
        if (returnTo) router.replace(returnTo);
      } else {
        await signIn(email, password);
      }
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setEmailTaken(message.includes('An account with this email already exists'));
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + Spacing.five, paddingBottom: insets.bottom + Spacing.four },
        ]}>
        <PageTransition enabled={Platform.OS === 'web'} style={styles.inner}>
          <View style={[styles.logo, { backgroundColor: theme.primary }]}>
            <Icon name="logo" size={28} color={theme.onPrimary} />
          </View>
          <ThemedText type="display" accessibilityRole="header">
            TravelWise
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {description}
          </ThemedText>

          {header}

          <Card style={styles.card}>
            <Segmented<Mode>
              value={mode}
              onChange={switchMode}
              options={[
                { value: 'sign-in', label: 'Sign In' },
                { value: 'sign-up', label: 'Create Account' },
              ]}
            />

            {isSignUp && (
              <Field
                label="Name (required)"
                hint="Shown to your group."
                value={name}
                onChangeText={setName}
                placeholder="e.g. Alex"
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
              />
            )}
            <View style={styles.fieldGroup}>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                onBlur={() => setEmailBlurred(true)}
                placeholder="you@example.com"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                keyboardType="email-address"
                textContentType={isSignUp ? 'username' : 'emailAddress'}
                returnKeyType="next"
              />
              {showEmailError && (
                <ThemedText type="caption" themeColor="warning">
                  Enter a valid email address.
                </ThemedText>
              )}
            </View>
            <Field
              label="Password"
              hint={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              textContentType={isSignUp ? 'newPassword' : 'password'}
              returnKeyType="go"
              onSubmitEditing={submit}
            />
            <Button
              label={
                busy
                  ? isSignUp
                    ? 'Creating account…'
                    : 'Signing in…'
                  : isSignUp
                    ? 'Create Account'
                    : 'Sign In'
              }
              disabled={!canSubmit}
              onPress={submit}
            />

            {!canSubmit && !busy && missingHint && (
              <ThemedText type="caption" themeColor="textSecondary" style={styles.helper}>
                {missingHint}
              </ThemedText>
            )}

            {error && (
              <View style={[styles.error, { backgroundColor: theme.warningSoft }]}>
                <ThemedText type="caption" themeColor="warning">
                  {error}
                </ThemedText>
                {emailTaken && (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => switchMode('sign-in')}
                    hitSlop={8}
                    style={styles.signInInstead}>
                    <ThemedText type="caption" themeColor="primary" style={styles.signInInsteadText}>
                      Sign in instead
                    </ThemedText>
                  </Pressable>
                )}
              </View>
            )}

            {initialMode === 'sign-up' && (
              <Pressable
                accessibilityRole="button"
                onPress={() => switchMode(isSignUp ? 'sign-in' : 'sign-up')}
                hitSlop={8}
                style={styles.signInInstead}>
                <ThemedText type="caption" themeColor="primary" style={styles.signInInsteadText}>
                  {isSignUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
                </ThemedText>
              </Pressable>
            )}
          </Card>
        </PageTransition>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 420,
    gap: Spacing.two,
  },
  logo: {
    width: 52,
    height: 52,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.two,
  },
  card: {
    gap: Spacing.three,
    marginTop: Spacing.three,
  },
  fieldGroup: {
    gap: Spacing.one + 2,
  },
  helper: {
    textAlign: 'center',
  },
  error: {
    padding: Spacing.two,
    borderRadius: Radius.small,
    gap: Spacing.one,
  },
  signInInstead: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
  },
  signInInsteadText: {
    fontWeight: 700,
    textDecorationLine: 'underline',
  },
});
