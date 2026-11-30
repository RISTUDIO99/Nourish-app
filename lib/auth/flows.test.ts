import assert from 'node:assert/strict';
import test from 'node:test';
import { completeSsoHandoff, runStagedSso, SsoFailure, ssoFailureText } from './staged-sso';
import { finishRecovery, requestRecovery, verifyRecovery, type RecoveryResource } from './password-recovery';

function ssoFixture() {
  const events: string[] = [];
  return {
    events, input: {
      ready: true, strategy: 'oauth_apple' as const,
      signIn: {
        firstFactorVerification: { externalVerificationRedirectURL: new URL('https://example.com/oauth'), status: 'verified' },
        createdSessionId: 'synthetic-session',
        async create() { events.push('provider-request'); },
        async reload() { events.push('session-verification'); },
      },
      signUp: { createdSessionId: 'synthetic-transferred-session', async create() { events.push('account-completion'); } },
      redirect: () => 'nourish-mobile://sso-callback',
      open: async () => { events.push('browser-return'); return { type: 'success', url: 'nourish-mobile://sso-callback?rotating_token_nonce=synthetic' }; },
      activate: async () => { events.push('session-activation'); },
    },
  };
}
test('staged SSO walks the real SDK boundaries in order; transferable account uses completion before activation', async () => {
  const f = ssoFixture();
  await runStagedSso(f.input);
  assert.deepEqual(f.events, ['provider-request', 'browser-return', 'session-verification', 'session-activation']);
  const transfer = ssoFixture();
  transfer.input.signIn.firstFactorVerification.status = 'transferable';
  await runStagedSso(transfer.input);
  assert.deepEqual(transfer.events, ['provider-request', 'browser-return', 'session-verification', 'account-completion', 'session-activation']);
});
test('provider rejection names provider-request, preserves only a safe code, and never opens browser', async () => {
  const f = ssoFixture();
  f.input.signIn.create = async () => { throw { errors: [{ code: 'form_param_value_invalid', long_message: 'PRIVATE DETAIL' }] }; };
  await assert.rejects(runStagedSso(f.input), error => {
    assert.ok(error instanceof SsoFailure);
    assert.equal(error.stage, 'provider-request');
    assert.match(ssoFailureText('Apple', error), /provider-request/);
    assert.doesNotMatch(ssoFailureText('Apple', error), /PRIVATE/);
    return true;
  });
  assert.equal(f.events.length, 0);
});
test('readiness, missing provider URL, browser cancellation, bad callback and activation failures are distinct', async () => {
  await assert.rejects(runStagedSso({ ...ssoFixture().input, ready: false }), { stage: 'readiness' });
  await assert.rejects(runStagedSso({ ...ssoFixture().input, signIn: {
    ...ssoFixture().input.signIn, firstFactorVerification: { status: null, externalVerificationRedirectURL: null },
  } }), { stage: 'provider-url' });
  await assert.rejects(runStagedSso({ ...ssoFixture().input, open: async () => ({ type: 'cancel' }) }), { stage: 'browser-return', code: 'cancel' });
  await assert.rejects(runStagedSso({ ...ssoFixture().input, open: async () => ({ type: 'success', url: 'not a URL' }) }), { stage: 'callback-read' });
  await assert.rejects(runStagedSso({ ...ssoFixture().input, activate: async () => { throw new Error('PRIVATE'); } }),
    { stage: 'session-activation', code: 'unknown_error' });
});
test('reload, transfer and missing-session failures cannot be reported as activation success', async () => {
  const reload = ssoFixture();
  reload.input.signIn.reload = async () => { throw new Error('Failed'); };
  await assert.rejects(runStagedSso(reload.input), { stage: 'session-verification' });
  const transfer = ssoFixture();
  transfer.input.signIn.firstFactorVerification.status = 'transferable';
  transfer.input.signUp.create = async () => { throw new Error('Failed'); };
  await assert.rejects(runStagedSso(transfer.input), { stage: 'account-completion' });
  await assert.rejects(runStagedSso({ ...ssoFixture().input, signIn: {
    ...ssoFixture().input.signIn, createdSessionId: null,
  } }), { stage: 'session-completion' });
});

function recoveryFixture() {
  const calls: string[] = [];
  const resource: RecoveryResource = {
    status: 'needs_identifier',
    async create({ identifier }) { calls.push(`identify:${identifier}`); resource.status = 'needs_first_factor'; return { error: null }; },
    async reset() { calls.push('reset-local-only'); resource.status = 'needs_identifier'; return { error: null }; },
    async finalize({ navigate }) { calls.push('activate-reset-session'); navigate(); return { error: null }; },
    resetPasswordEmailCode: {
      async sendCode() { calls.push('send-reset-code'); return { error: null }; },
      async verifyCode() { calls.push('verify-code'); resource.status = 'needs_new_password'; return { error: null }; },
      async submitPassword() { calls.push('submit-new-password'); resource.status = 'complete'; return { error: null }; },
    },
  };
  return { resource, calls };
}
test('callback route handoff verifies the nonce and activates only a session supplied by Clerk', async () => {
  const f = ssoFixture();
  const sessions: string[] = [];
  await completeSsoHandoff({
    signIn: f.input.signIn, signUp: f.input.signUp, nonce: 'synthetic-callback',
    activate: async session => { sessions.push(session); },
  });
  assert.deepEqual(f.events, ['session-verification']);
  assert.deepEqual(sessions, ['synthetic-session']);
});
test('callback route and AuthSession share one nonce verification and activation for the same attempt', async () => {
  const f = ssoFixture();
  const input = { ...f.input, nonce: 'synthetic-callback' };
  const first = completeSsoHandoff(input);
  const second = completeSsoHandoff(input);
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.deepEqual(f.events, ['session-verification', 'session-activation']);
  await assert.rejects(completeSsoHandoff({ ...input, nonce: 'different-callback' }),
    { stage: 'callback-read', code: 'callback_nonce_mismatch' });
});
test('missing callback nonce never reloads or activates; callback transfer finishes before activation', async () => {
  const missing = ssoFixture();
  await assert.rejects(completeSsoHandoff({ ...missing.input, nonce: '' }),
    { stage: 'callback-read', code: 'missing_callback_nonce' });
  assert.deepEqual(missing.events, []);
  const transfer = ssoFixture();
  transfer.input.signIn.firstFactorVerification.status = 'transferable';
  await completeSsoHandoff({ ...transfer.input, nonce: 'synthetic-transfer' });
  assert.deepEqual(transfer.events, ['session-verification', 'account-completion', 'session-activation']);
});
test('recovery identifies, verifies, replaces password and activates its reset session without a second sign-in', async () => {
  const f = recoveryFixture();
  await requestRecovery(f.resource, ' fixture@example.com ');
  await verifyRecovery(f.resource, '424242');
  await finishRecovery(f.resource, 'synthetic-password-only', () => f.calls.push('navigate'));
  assert.deepEqual(f.calls, ['identify:fixture@example.com', 'send-reset-code', 'verify-code', 'submit-new-password', 'activate-reset-session', 'navigate']);
  assert.equal(f.resource.status, 'complete');
});
test('rejected requests/codes/passwords do not silently advance or clear a failed flow', async () => {
  const f = recoveryFixture();
  f.resource.create = async () => ({ error: new Error('Synthetic identify failure') });
  await assert.rejects(requestRecovery(f.resource, 'fixture@example.com'), /identify failure/);
  assert.deepEqual(f.calls, []);
  f.resource.resetPasswordEmailCode.verifyCode = async () => ({ error: new Error('Synthetic wrong code') });
  await assert.rejects(verifyRecovery(f.resource, '000000'), /wrong code/);
  f.resource.resetPasswordEmailCode.submitPassword = async () => ({ error: new Error('Synthetic weak password') });
  await assert.rejects(finishRecovery(f.resource, 'short', () => assert.fail('Must not navigate')), /weak password/);
  assert.deepEqual(f.calls, []);
});
test('additional verification and unexpected code state never claim a finished reset', async () => {
  const f = recoveryFixture();
  f.resource.resetPasswordEmailCode.verifyCode = async () => ({ error: null });
  await assert.rejects(verifyRecovery(f.resource, '424242'), /not verified/);
  f.resource.resetPasswordEmailCode.submitPassword = async () => {
    f.resource.status = 'needs_second_factor'; return { error: null };
  };
  await assert.rejects(finishRecovery(f.resource, 'synthetic-password-only', () => assert.fail('Must not navigate')), /Additional account verification/);
  assert.deepEqual(f.calls, []);
});
test('reset activation failure is surfaced without local reset or successful navigation', async () => {
  const f = recoveryFixture();
  f.resource.finalize = async () => ({ error: new Error('Synthetic activation failure') });
  await assert.rejects(finishRecovery(f.resource, 'synthetic', () => assert.fail('Must not navigate')), /activation failure/);
  assert.deepEqual(f.calls, ['submit-new-password']);
});
