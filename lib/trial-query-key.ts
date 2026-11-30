export function getTrialStatusQueryKeyForSession(
  endpointKey: readonly unknown[],
  userId: string | null | undefined,
  sessionId: string | null | undefined,
) {
  return [
    ...endpointKey,
    userId ?? null,
    sessionId ?? null,
  ] as const;
}
