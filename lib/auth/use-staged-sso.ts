import { useRef, useState } from 'react';
import { useSignIn, useSignUp } from '@clerk/expo/legacy';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { router } from 'expo-router';
import { runStagedSso, SsoFailure, ssoFailureText } from './staged-sso';

export function useStagedSSO() {
  const { signIn, setActive, isLoaded: signInLoaded } = useSignIn();
  const { signUp, isLoaded: signUpLoaded } = useSignUp();
  const [activeSso, setActiveSso] = useState<'google' | 'apple' | null>(null);
  const [ssoError, setSsoError] = useState<string | null>(null);
  const busy = useRef(false);
  async function beginSso(strategy: 'oauth_google' | 'oauth_apple') {
    if (busy.current) return;
    busy.current = true;
    const provider = strategy === 'oauth_apple' ? 'apple' : 'google';
    setActiveSso(provider);
    setSsoError(null);
    try {
      await runStagedSso({
        ready: Boolean(signInLoaded && signUpLoaded && setActive), strategy, signIn, signUp,
        redirect: () => AuthSession.makeRedirectUri({ scheme: 'nourish-mobile', path: 'sso-callback' }),
        open: (url, redirect) => WebBrowser.openAuthSessionAsync(url, redirect),
        activate: session => setActive!({ session, navigate: () => router.replace('/(tabs)') }),
      });
    } catch (error) {
      const failure = error instanceof SsoFailure ? error : new SsoFailure('readiness', 'unknown_error');
      console.warn('[Nourish sign-in]', { provider, stage: failure.stage, code: failure.code });
      setSsoError(ssoFailureText(provider === 'apple' ? 'Apple' : 'Google', failure));
    } finally {
      busy.current = false;
      setActiveSso(null);
    }
  }
  return { activeSso, ssoError, beginSso };
}
