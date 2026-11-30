import assert from 'node:assert/strict';
import test from 'node:test';
import { applyOwnerAccess, ownerResponseMatchesAccount } from './owner-access-policy';
import { getSubscriptionAccess } from './subscription-access';

test('an authenticated owner receives full access without a store purchase', () => {
  const isOwner = ownerResponseMatchesAccount('user_owner', { userId: 'user_owner', isOwner: true });
  assert.deepEqual(applyOwnerAccess(getSubscriptionAccess(), isOwner), {
    isPremium: true, isFounderDiamond: true, hasLegacyRoomAccess: true,
  });
});

test('other accounts, stale responses, missing sessions and failures cannot grant owner access', () => {
  for (const isOwner of [
    ownerResponseMatchesAccount('user_member', { userId: 'user_owner', isOwner: true }),
    ownerResponseMatchesAccount('user_member', { userId: 'user_member', isOwner: false }),
    ownerResponseMatchesAccount(null, { userId: 'user_owner', isOwner: true }),
    ownerResponseMatchesAccount('user_owner', undefined),
  ]) {
    assert.equal(isOwner, false);
    const existingAccess = getSubscriptionAccess();
    assert.strictEqual(applyOwnerAccess(existingAccess, isOwner), existingAccess);
  }
});

test('existing paid member access is not changed by an owner lookup', () => {
  const premium = { isPremium: true, isFounderDiamond: false, hasLegacyRoomAccess: false };
  const founder = { isPremium: true, isFounderDiamond: true, hasLegacyRoomAccess: true };
  assert.strictEqual(applyOwnerAccess(premium, false), premium);
  assert.strictEqual(applyOwnerAccess(founder, false), founder);
});
