type Result = { error: unknown };
export type DeviceTrustSignIn = {
  status: string | null;
  password(params: { emailAddress: string; password: string }): Promise<Result>;
  mfa: {
    sendEmailCode(): Promise<Result>;
    verifyEmailCode(params: { code: string }): Promise<Result>;
  };
  finalize(params: { navigate: () => void }): Promise<Result>;
};
function requireSuccess(result: Result) { if (result.error) throw result.error; }
async function finalize(resource: DeviceTrustSignIn, navigate: () => void) {
  if (resource.status !== 'complete') {
    throw new Error(`Sign-in requires additional verification (${resource.status ?? 'unknown'}).`);
  }
  requireSuccess(await resource.finalize({ navigate }));
}
export async function passwordSignIn(resource: DeviceTrustSignIn,
  credentials: { emailAddress: string; password: string }, navigate: () => void) {
  requireSuccess(await resource.password(credentials));
  if (resource.status === 'needs_client_trust') {
    // Preserve Clerk's new-device protection; do not bypass or disable it.
    requireSuccess(await resource.mfa.sendEmailCode());
    return 'verify-device' as const;
  }
  await finalize(resource, navigate);
  return 'complete' as const;
}
export async function verifyDevice(resource: DeviceTrustSignIn, code: string, navigate: () => void) {
  if (!/^\d{6}$/.test(code.trim())) throw new Error('Enter the six-digit code from your email.');
  requireSuccess(await resource.mfa.verifyEmailCode({ code: code.trim() }));
  await finalize(resource, navigate);
}
export async function resendDeviceCode(resource: DeviceTrustSignIn) {
  if (resource.status !== 'needs_client_trust') throw new Error('This device check is no longer active. Return to sign-in.');
  requireSuccess(await resource.mfa.sendEmailCode());
}
