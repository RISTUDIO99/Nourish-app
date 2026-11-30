import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSignIn, useSignUp } from '@clerk/expo/legacy';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useColors } from '@/hooks/useColors';
import { completeSsoHandoff, SsoFailure, ssoFailureText } from '@/lib/auth/staged-sso';

// On web, let the AuthSession opener receive its return when one exists.
WebBrowser.maybeCompleteAuthSession();

export default function SsoCallbackScreen() {
  const colors = useColors();
  const { rotating_token_nonce: returnedNonce } = useLocalSearchParams<{ rotating_token_nonce?: string | string[] }>();
  const nonce = typeof returnedNonce === 'string' ? returnedNonce : '';
  const { signIn, setActive, isLoaded: signInLoaded } = useSignIn();
  const { signUp, isLoaded: signUpLoaded } = useSignUp();
  const [failure, setFailure] = useState<SsoFailure | null>(null);

  useEffect(() => {
    if (!signInLoaded || !signUpLoaded || !signIn || !signUp || !setActive) return;
    let mounted = true;
    const completion = !nonce
      ? Promise.reject(new SsoFailure('callback-read', 'missing_callback_nonce'))
      : !signIn.id
        ? Promise.reject(new SsoFailure('session-verification', 'missing_sign_in_attempt'))
        : completeSsoHandoff({
          signIn, signUp, nonce,
          // The auth layout/continuation navigates after verified activation.
          activate: session => setActive({ session, navigate: () => {} }),
        });
    void completion.then(() => {
      if (mounted) router.replace('/(tabs)');
    }, error => {
      if (!mounted) return;
      const safe = error instanceof SsoFailure ? error : new SsoFailure('session-verification', 'unknown_error');
      console.warn('[Nourish SSO callback]', { stage: safe.stage, code: safe.code });
      setFailure(safe);
    });
    return () => { mounted = false; };
  }, [nonce, signInLoaded, signUpLoaded, signIn, signUp, setActive]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
        {failure ? 'Sign-in needs another try' : 'Finishing sign-in'}
      </Text>
      {failure ? (
        <>
          <Text accessibilityRole="alert" style={[styles.copy, { color: colors.foreground }]}>
            {ssoFailureText('Account', failure)}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Return to welcome"
            onPress={() => router.replace('/(auth)/welcome')}
            style={[styles.button, { backgroundColor: colors.primary }]}>
            <Text style={{ color: colors.primaryForeground, fontWeight: '600' }}>Return to welcome</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator accessibilityLabel="Completing sign-in" color={colors.primary} />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: 28, gap: 20 },
  title: { fontSize: 26, fontWeight: '600' },
  copy: { fontSize: 16, lineHeight: 24 },
  button: { minHeight: 48, padding: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
});
