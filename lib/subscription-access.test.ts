import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomerInfo } from 'react-native-purchases';
import { getSubscriptionAccess } from './subscription-access';

function customerWithActiveEntitlements(...identifiers: string[]): CustomerInfo {
  return {
    entitlements: {
      active: Object.fromEntries(identifiers.map((identifier) => [identifier, { identifier }])),
    },
  } as unknown as CustomerInfo;
}

const free = {
  isPremium: false,
  isFounderDiamond: false,
  hasLegacyRoomAccess: false,
};
const premium = {
  isPremium: true,
  isFounderDiamond: false,
  hasLegacyRoomAccess: false,
};
const founder = {
  isPremium: true,
  isFounderDiamond: true,
  hasLegacyRoomAccess: true,
};

test('Essentials, Pro and Premium entitlement holders retain Premium access', () => {
  for (const identifier of ['essentials', 'pro', 'premium', 'ESSENTIALS', 'Pro']) {
    assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements(identifier)), premium, identifier);
  }
});

test('Founder, lifetime and legacy entitlement holders retain Founder Diamond and Legacy Room', () => {
  for (const identifier of ['founder', 'founder_diamond', 'lifetime', 'legacy', 'legacy_room_access', 'FOUNDER']) {
    assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements(identifier)), founder, identifier);
  }
});

test('absent, expired and unknown active entitlements cannot unlock paid access', () => {
  assert.deepEqual(getSubscriptionAccess(), free);
  assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements()), free);
  assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements('unknown_plan')), free);
  // RevenueCat excludes expired/revoked entitlements from `active` even when
  // they remain listed in the customer's history.
  const expired = {
    entitlements: {
      active: {},
      all: { pro: { identifier: 'pro', expirationDate: '2026-01-01T00:00:00Z' } },
    },
  } as unknown as CustomerInfo;
  assert.deepEqual(getSubscriptionAccess(expired), free);
});

test('multiple entitlements use the highest access level without granting access to a different account', () => {
  assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements('essentials', 'legacy')), founder);
  assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements('premium', 'unrecognized')), premium);
  assert.deepEqual(getSubscriptionAccess(customerWithActiveEntitlements('unrecognized')), free);
});