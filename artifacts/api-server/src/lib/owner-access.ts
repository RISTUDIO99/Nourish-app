/**
 * The existing owner allowlist is authorization, not a store entitlement.
 * Never infer ownership from an email, a purchase, or client-supplied metadata.
 */
export function isOwnerAccount(
  userId: string | null | undefined,
  configuredOwnerId: string | undefined = process.env.OWNER_CLERK_USER_ID,
): boolean {
  const ownerId = configuredOwnerId?.trim();
  return Boolean(
    userId &&
      ownerId &&
      /^user_[A-Za-z0-9]+$/.test(ownerId) &&
      userId === ownerId,
  );
}
// Owner-link note (no logic change): OWNER_CLERK_USER_ID is set in Replit Secrets; republish after a secret change so the live deployment picks up the current value.
