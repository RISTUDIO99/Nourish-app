import assert from 'node:assert/strict';
import test from 'node:test';
import { freshOwnerGrant } from './owner-freshness';

const verified = {
  signedIn: true, userId: 'owner', sessionId: 'session-a', connectivity: true,
  foreground: true, success: true, fetchStatus: 'idle' as const, updatedAt: 101, boundary: 100,
  response: { userId: 'owner', isOwner: true },
};
test('only a current, completed, authenticated server verification grants owner access', () => {
  assert.equal(freshOwnerGrant(verified), true);
  for (const change of [
    { signedIn: false }, { userId: null }, { sessionId: null }, { connectivity: false },
    { connectivity: null }, { foreground: false }, { success: false },
    { fetchStatus: 'paused' as const }, { fetchStatus: 'fetching' as const },
    { updatedAt: 99 }, { response: undefined },
    { response: { userId: 'another-account', isOwner: true } },
    { response: { userId: 'owner', isOwner: false } },
  ]) assert.equal(freshOwnerGrant({ ...verified, ...change }), false);
});
