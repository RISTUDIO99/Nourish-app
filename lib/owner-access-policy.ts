import type { SubscriptionAccess } from './subscription-access';

export function ownerResponseMatchesAccount(
  userId: string | null | undefined,
  response: { userId: string; isOwner: boolean } | undefined,
): boolean {
  return Boolean(userId && response?.userId === userId && response.isOwner === true);
}

export function applyOwnerAccess(access: SubscriptionAccess, isOwner: boolean): SubscriptionAccess {
  if (!isOwner) return access;
  return { isPremium: true, isFounderDiamond: true, hasLegacyRoomAccess: true };
}
