import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import type { usePasswordRecovery } from '@/lib/auth/use-password-recovery';

type Recovery = ReturnType<typeof usePasswordRecovery>;

const steps = { email: 1, code: 2, password: 3 } as const;

export default function PasswordRecoveryView({ recovery, onBack }: { recovery: Recovery; onBack: () => void }) {
  const colors = useColors();
  const { phase, busy } = recovery;
  const input = [styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }, busy && styles.dim];
  const label = [styles.label, { color: colors.foreground }];

  function Primary({ testID, text, busyText, onPress, disabled }: { testID: string; text: string; busyText: string; onPress: () => void; disabled?: boolean }) {
    const off = busy || disabled;
    return (
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={text} accessibilityState={{ disabled: !!off, busy }}
        disabled={off} onPress={onPress}
        style={({ pressed }) => [styles.button, { backgroundColor: colors.primary }, (off || pressed) && styles.dim]}>
        <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>{busy ? busyText : text}</Text>
      </Pressable>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" accessibilityLabel="Back to sign in" disabled={busy} onPress={onBack}
          hitSlop={8} style={({ pressed }) => [styles.back, (busy || pressed) && styles.dim]}>
          <Text style={[styles.link, { color: colors.primary }]}>‹ Back to sign in</Text>
        </Pressable>
        <Text style={[styles.kicker, { color: colors.accent }]}>STEP {steps[phase]} OF 3</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
          {phase === 'email' ? 'Reset your password' : phase === 'code' ? 'Check your email' : 'Choose a new password'}
        </Text>

        {phase === 'email' ? (
          <>
            <Text style={[styles.copy, { color: colors.mutedForeground }]}>We’ll email you a six-digit code to reset your password.</Text>
            <Text style={label}>Email address</Text>
            <TextInput testID="reset-email" accessibilityLabel="Email address" value={recovery.email} onChangeText={recovery.setEmail}
              editable={!busy} autoCapitalize="none" autoComplete="email" textContentType="emailAddress" keyboardType="email-address"
              returnKeyType="send" onSubmitEditing={() => void recovery.begin()} style={input} />
            <Primary testID="reset-send" text="Send reset code" busyText="Sending…" disabled={!recovery.email.trim()} onPress={() => void recovery.begin()} />
          </>
        ) : null}

        {phase === 'code' ? (
          <>
            <Text style={[styles.copy, { color: colors.mutedForeground }]}>Enter the six-digit code we sent to {recovery.email.trim()}.</Text>
            <Text style={label}>Six-digit code</Text>
            <TextInput testID="reset-code" accessibilityLabel="Six-digit code" value={recovery.code}
              onChangeText={(t) => recovery.setCode(t.replace(/[^0-9]/g, '').slice(0, 6))}
              editable={!busy} autoComplete="one-time-code" textContentType="oneTimeCode" keyboardType="number-pad" maxLength={6}
              style={[input, styles.code]} />
            <Primary testID="reset-verify" text="Verify code" busyText="Checking…" disabled={recovery.code.length !== 6} onPress={() => void recovery.verify()} />
            <Pressable testID="reset-resend" accessibilityRole="button"
              accessibilityState={{ disabled: busy || recovery.resendSeconds > 0 }}
              disabled={busy || recovery.resendSeconds > 0} onPress={() => void recovery.resend()}
              style={({ pressed }) => [styles.secondary, { borderColor: colors.border }, (busy || recovery.resendSeconds > 0 || pressed) && styles.dim]}>
              <Text style={[styles.secondaryText, { color: colors.foreground }]}>
                {recovery.resendSeconds > 0 ? `Resend code in ${recovery.resendSeconds}s` : 'Resend code'}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={recovery.reset}
              style={({ pressed }) => [styles.back, (busy || pressed) && styles.dim]}>
              <Text style={[styles.link, { color: colors.primary, textAlign: 'center' }]}>Use a different email</Text>
            </Pressable>
          </>
        ) : null}

        {phase === 'password' ? (
          <>
            <Text style={[styles.copy, { color: colors.mutedForeground }]}>Use at least 15 characters. After updating your password, you’ll be signed in on this device.</Text>
            <Text style={label}>New password</Text>
            <TextInput testID="reset-password" accessibilityLabel="New password" accessibilityHint="At least 15 characters"
              value={recovery.password} onChangeText={recovery.setPassword} editable={!busy} secureTextEntry
              autoComplete="new-password" textContentType="newPassword" style={input} />
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>{recovery.password.length} of 15 characters minimum</Text>
            <Text style={label}>Confirm new password</Text>
            <TextInput testID="reset-confirm" accessibilityLabel="Confirm new password" value={recovery.confirmation}
              onChangeText={recovery.setConfirmation} editable={!busy} secureTextEntry autoComplete="new-password"
              textContentType="newPassword" style={input} />
            <Primary testID="reset-complete" text="Update password and sign in" busyText="Signing in…"
              disabled={!recovery.password || !recovery.confirmation} onPress={() => void recovery.complete()} />
          </>
        ) : null}

        {recovery.error ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.alert, { borderColor: colors.destructive }]}>
            <Text style={[styles.error, { color: colors.destructive }]}>{recovery.error}</Text>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 25, paddingTop: 72, paddingBottom: 48, gap: 12 },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1.6, marginTop: 8 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '600' },
  copy: { fontSize: 15, lineHeight: 22, marginBottom: 6 },
  label: { fontSize: 14, fontWeight: '600' },
  hint: { fontSize: 13, marginTop: -4 },
  input: { borderWidth: 1, borderRadius: 15, minHeight: 53, paddingHorizontal: 15, fontSize: 16 },
  code: { fontSize: 22, letterSpacing: 8, textAlign: 'center' },
  button: { minHeight: 53, borderRadius: 27, justifyContent: 'center', alignItems: 'center', marginTop: 7 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  secondary: { minHeight: 48, borderRadius: 25, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '600' },
  link: { fontSize: 14, fontWeight: '600' },
  alert: { borderWidth: 1, borderRadius: 14, padding: 12 },
  error: { fontSize: 14, lineHeight: 20 },
  dim: { opacity: 0.6 },
});
