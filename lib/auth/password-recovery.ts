type Result = { error: unknown };
export type RecoveryResource = {
  status: string | null;
  create(params: { identifier: string }): Promise<Result>;
  reset(): Promise<Result>;
  finalize(params: { navigate: () => void }): Promise<Result>;
  resetPasswordEmailCode: {
    sendCode(): Promise<Result>;
    verifyCode(params: { code: string }): Promise<Result>;
    submitPassword(params: { password: string }): Promise<Result>;
  };
};
function requireSuccess(result: Result) { if (result.error) throw result.error; }
export async function requestRecovery(resource: RecoveryResource, email: string) {
  requireSuccess(await resource.create({ identifier: email.trim() }));
  requireSuccess(await resource.resetPasswordEmailCode.sendCode());
}
export async function verifyRecovery(resource: RecoveryResource, code: string) {
  requireSuccess(await resource.resetPasswordEmailCode.verifyCode({ code: code.trim() }));
  if (resource.status !== 'needs_new_password') throw new Error('The code was not verified. Request one new code before continuing.');
}
export async function finishRecovery(resource: RecoveryResource, password: string, navigate: () => void) {
  requireSuccess(await resource.resetPasswordEmailCode.submitPassword({ password }));
  if (resource.status !== 'complete') throw new Error('Additional account verification is required before this reset can finish.');
  // Clerk finalize activates the session created by this completed reset.
  // A local reset is not sign-out and must not precede a fresh sign-in.
  requireSuccess(await resource.finalize({ navigate }));
}
