/**
 * Existing platforms keep their existing purchase-based access.
 * Only the iOS implementation opts into the owner authorization endpoint.
 */
export function useOwnerAccess(): boolean {
  return false;
}
