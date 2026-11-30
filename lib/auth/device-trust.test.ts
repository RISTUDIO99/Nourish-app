import assert from 'node:assert/strict';
import test from 'node:test';
import { passwordSignIn, verifyDevice, resendDeviceCode, type DeviceTrustSignIn } from './device-trust';

function fixture() {
  const events: string[] = [];
  const resource: DeviceTrustSignIn = {
    status: 'needs_identifier',
    async password() { events.push('password-accepted'); resource.status = 'needs_client_trust'; return { error: null }; },
    mfa: {
      async sendEmailCode() { events.push('send-device-code'); return { error: null }; },
      async verifyEmailCode() { events.push('verify-device-code'); resource.status = 'complete'; return { error: null }; },
    },
    async finalize({ navigate }) { events.push('finalize'); navigate(); return { error: null }; },
  };
  return { resource, events, navigate: () => { events.push('navigate'); } };
}
test('accepted password waits for device trust before finalizing; email verification completes the same sign-in', async () => {
  const f = fixture();
  assert.equal(await passwordSignIn(f.resource, { emailAddress: 'synthetic@example.com', password: 'synthetic-only' }, f.navigate), 'verify-device');
  assert.deepEqual(f.events, ['password-accepted', 'send-device-code']);
  await verifyDevice(f.resource, '424242', f.navigate);
  assert.deepEqual(f.events, ['password-accepted', 'send-device-code', 'verify-device-code', 'finalize', 'navigate']);
});
test('trusted device with complete password result finalizes without sending a device code', async () => {
  const f = fixture();
  f.resource.password = async () => { f.resource.status = 'complete'; return { error: null }; };
  assert.equal(await passwordSignIn(f.resource, { emailAddress: 'synthetic@example.com', password: 'synthetic-only' }, f.navigate), 'complete');
  assert.deepEqual(f.events, ['finalize', 'navigate']);
});
test('rejected code, incomplete verification and finalize errors are not reported as success', async () => {
  const f = fixture();
  await assert.rejects(verifyDevice(f.resource, '1', f.navigate), /six-digit/);
  f.resource.mfa.verifyEmailCode = async () => ({ error: new Error('Synthetic rejected code') });
  await assert.rejects(verifyDevice(f.resource, '000000', f.navigate), /rejected code/);
  assert.equal(f.events.length, 0);
  await assert.rejects(resendDeviceCode(f.resource), /no longer active/);
  f.resource.status = 'needs_client_trust';
  f.resource.mfa.verifyEmailCode = async () => ({ error: null });
  await assert.rejects(verifyDevice(f.resource, '424242', f.navigate), /needs_client_trust/);
  f.resource.status = 'complete';
  f.resource.finalize = async () => ({ error: new Error('Synthetic activation failure') });
  await assert.rejects(verifyDevice(f.resource, '424242', f.navigate), /activation failure/);
  assert.equal(f.events.length, 0);
});
