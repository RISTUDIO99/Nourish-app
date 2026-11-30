import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSignIn } from '@clerk/expo';
import { router } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { recoveryMessage } from '@/lib/auth/flow-errors';
import { usePasswordRecovery } from '@/lib/auth/use-password-recovery';
import PasswordRecoveryView from './PasswordRecoveryView';
import { passwordSignIn, resendDeviceCode, verifyDevice } from '@/lib/auth/device-trust';

export default function SignInWithRecovery() {
  const colors = useColors();
  const { signIn, errors, fetchStatus } = useSignIn();
  const [emailAddress, setEmailAddress] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [verifyingDevice, setVerifyingDevice] = useState(false);
  const [deviceCode, setDeviceCode] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const inFlight = useRef(false);
  useEffect(() => {
    if (!verifyingDevice) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [verifyingDevice]);

  const recovery = usePasswordRecovery(() => {
    setPassword('');
    router.replace('/(tabs)');
  });

  const busy = submitting || fetchStatus === 'fetching';

  async function perform(action: () => Promise<void>) {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setSubmitError(recoveryMessage(error));
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }
  }
  function startCooldown() {
    setResendAt(Date.now() + 60_000);
    setClock(Date.now());
  }
  function submit() {
    return perform(async () => {
      const result = await passwordSignIn(signIn, { emailAddress: emailAddress.trim(), password },
        () => router.replace('/(tabs)'));
      if (result === 'verify-device') {
        setPassword('');
        setDeviceCode('');
        startCooldown();
        setVerifyingDevice(true);
      }
    });
  }
  function confirmDevice() {
    return perform(async () => {
      await verifyDevice(signIn, deviceCode, () => router.replace('/(tabs)'));
      setDeviceCode('');
    });
  }
  function resend() {
    if (Date.now() < resendAt) return;
    return perform(async () => {
      await resendDeviceCode(signIn);
      setDeviceCode('');
      startCooldown();
    });
  }
  function cancelDeviceCheck() {
    return perform(async () => {
      const result = await signIn.reset();
      if (result.error) throw result.error;
      setVerifyingDevice(false);
      setDeviceCode('');
      setPassword('');
    });
  }

  function openRecovery() {
    recovery.reset();
    recovery.setEmail(emailAddress.trim());
    setSubmitError(null);
    setNotice(null);
    setRecovering(true);
  }

  function closeRecovery() {
    if (recovery.busy) return;
    recovery.reset();
    recovery.setCode('');
    recovery.setPassword('');
    recovery.setConfirmation('');
    setRecovering(false);
  }

  if (recovering) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        <PasswordRecoveryView recovery={recovery} onBack={closeRecovery} />
      </View>
    );
  }

  if (verifyingDevice) {
    const resendSeconds = Math.max(0, Math.ceil((resendAt - clock) / 1000));
    return (
      <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
          <Text style={[styles.kicker, { color: colors.accent }]}>ONE MORE SECURITY STEP</Text>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Verify this device.</Text>
          <Text style={[styles.copy, { color: colors.mutedForeground }]}>
            Your password was accepted. Enter the six-digit code sent to your email to finish signing in on this device.
          </Text>
          <Text style={{ color: colors.foreground }}>Email verification code</Text>
          <TextInput testID="device-trust-code" accessibilityLabel="Device verification code"
            value={deviceCode} onChangeText={value => setDeviceCode(value.replace(/\D/g, '').slice(0, 6))}
            editable={!busy} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6}
            style={[styles.input, { color: colors.foreground, borderColor: colors.border }]} />
          {submitError ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{submitError}</Text> : null}
          <Pressable testID="device-trust-verify" accessibilityRole="button" accessibilityLabel="Verify device and sign in"
            disabled={busy || deviceCode.length !== 6} onPress={() => void confirmDevice()}
            style={[styles.button, { backgroundColor: colors.primary }, (busy || deviceCode.length !== 6) && styles.dim]}>
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>{busy ? 'Verifying…' : 'Verify and sign in'}</Text>
          </Pressable>
          <Pressable testID="device-trust-resend" accessibilityRole="button" disabled={busy || resendSeconds > 0}
            onPress={() => void resend()} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={[styles.link, { color: colors.primary }]}>{resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend code'}</Text>
          </Pressable>
          <Pressable testID="device-trust-back" accessibilityRole="button" disabled={busy}
            onPress={() => void cancelDeviceCheck()} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={[styles.link, { color: colors.primary }]}>Back to sign in</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const errorText = submitError ?? errors.fields.identifier?.message ?? errors.fields.password?.message;
  const input = [styles.input, { color: colors.foreground, borderColor: colors.border }];

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <Text style={[styles.kicker, { color: colors.accent }]}>WELCOME BACK</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>Return to your Nourish rhythm.</Text>
        <Text style={[styles.copy, { color: colors.mutedForeground }]}>Sign in to restore your account, trial, and purchases on this device.</Text>
        {notice ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.notice, { borderColor: colors.primary }]}>
            <Text style={[styles.noticeText, { color: colors.foreground }]}>{notice}</Text>
          </View>
        ) : null}
        <TextInput testID="sign-in-email" accessibilityLabel="Email address" value={emailAddress} onChangeText={setEmailAddress} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="Email address" placeholderTextColor={colors.mutedForeground} style={input} />
        <TextInput testID="sign-in-password" accessibilityLabel="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" placeholder="Password" placeholderTextColor={colors.mutedForeground} style={input} />
        <Pressable testID="forgot-password" accessibilityRole="button" accessibilityLabel="Forgot password?" disabled={busy} onPress={openRecovery}
          style={({ pressed }) => [styles.forgot, (busy || pressed) && styles.dim]}>
          <Text style={[styles.forgotText, { color: colors.primary }]}>Forgot password?</Text>
        </Pressable>
        {errorText ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.destructive }]}>{errorText}</Text> : null}
        <Pressable testID="sign-in-submit" accessibilityRole="button" accessibilityLabel="Sign in" disabled={busy || !emailAddress || !password} onPress={() => void submit()} style={[styles.button, { backgroundColor: colors.primary }, busy && styles.dim]}>
          <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>{busy ? 'Signing in…' : 'Sign in'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/(auth)/sign-up')} style={styles.linkHit}>
          <Text style={[styles.link, { color: colors.primary }]}>New here? Create an account</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { padding: 25, paddingTop: 108, paddingBottom: 48, gap: 14 },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.6 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '600' },
  copy: { fontSize: 14, lineHeight: 21, marginBottom: 12 },
  notice: { borderWidth: 1, borderRadius: 14, padding: 12 },
  noticeText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  input: { borderWidth: 1, borderRadius: 15, minHeight: 53, paddingHorizontal: 15, fontSize: 15 },
  forgot: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-end', marginTop: -6 },
  forgotText: { fontSize: 14, fontWeight: '600' },
  button: { minHeight: 53, borderRadius: 27, justifyContent: 'center', alignItems: 'center', marginTop: 7 },
  buttonText: { fontSize: 14, fontWeight: '700' },
  linkHit: { minHeight: 44, justifyContent: 'center' },
  link: { textAlign: 'center', fontSize: 13, fontWeight: '600' },
  error: { fontSize: 12 },
  dim: { opacity: 0.6 },
});
