export function freshOwnerGrant(input: {
  signedIn: boolean; userId: string | null | undefined; sessionId: string | null | undefined;
  connectivity: boolean | null; foreground: boolean; success: boolean;
  fetchStatus: 'idle' | 'fetching' | 'paused'; updatedAt: number; boundary: number;
  response: { userId: string; isOwner: boolean } | undefined;
}) {
  return Boolean(input.signedIn && input.userId && input.sessionId &&
    input.connectivity === true && input.foreground && input.success &&
    input.fetchStatus === 'idle' && input.updatedAt >= input.boundary &&
    input.response?.userId === input.userId && input.response.isOwner === true);
}
