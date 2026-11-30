import assert from 'node:assert/strict';
import test from 'node:test';
import { getTrialStatusQueryKeyForSession } from './trial-query-key';

const endpointKey = ['/api/trial/status'] as const;

test('trial cache identity separates users and sessions while retaining the endpoint', () => {
  const firstSession = getTrialStatusQueryKeyForSession(endpointKey, 'user-a', 'session-a');
  assert.deepEqual(firstSession.slice(0, 1), ['/api/trial/status']);
  assert.notDeepEqual(firstSession, getTrialStatusQueryKeyForSession(endpointKey, 'user-b', 'session-a'));
  assert.notDeepEqual(firstSession, getTrialStatusQueryKeyForSession(endpointKey, 'user-a', 'session-b'));
});

test('missing identity values are represented explicitly and cannot collide with an account session', () => {
  const signedOut = getTrialStatusQueryKeyForSession(endpointKey, undefined, undefined);
  assert.deepEqual(signedOut.slice(-2), [null, null]);
  assert.notDeepEqual(signedOut, getTrialStatusQueryKeyForSession(endpointKey, 'user-a', 'session-a'));
});
