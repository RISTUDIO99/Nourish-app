import { clerkErrorCode } from './flow-errors';
export type SsoStage = 'readiness' | 'callback-configuration' | 'provider-request' |
  'provider-url' | 'browser-return' | 'callback-read' | 'session-verification' |
  'account-completion' | 'session-completion' | 'session-activation';
type SignIn = {
  id?: string | null;
  create(params: { strategy: 'oauth_apple' | 'oauth_google'; redirectUrl: string }): Promise<unknown>;
  reload(params: { rotatingTokenNonce: string }): Promise<unknown>;
  firstFactorVerification: { externalVerificationRedirectURL: { toString(): string } | null; status: string | null };
  createdSessionId: string | null;
};
type SignUp = { create(params: { transfer: true }): Promise<unknown>; createdSessionId: string | null };
export class SsoFailure extends Error {
  constructor(readonly stage: SsoStage, readonly code: string) { super(`${stage}: ${code}`); }
}
export function ssoFailureText(provider: string, failure: SsoFailure) {
  if (failure.stage === 'provider-request' && failure.code === 'form_param_value_invalid') {
    return `${provider} sign-in was rejected by this sign-in environment at the provider-request step. Reference: ${failure.code}.`;
  }
  if (failure.code === 'cancel' || failure.code === 'dismiss') {
    return `${provider} sign-in was cancelled at the browser-return step.`;
  }
  return `${provider} sign-in could not finish at the ${failure.stage} step. Reference: ${failure.code}.`;
}
type Handoff = {
  signIn: SignIn; signUp: SignUp; nonce: string;
  activate: (sessionId: string) => Promise<unknown>;
};
// AuthSession and the router can both observe the same return. Keep one
// in-memory result for the current server attempt; never persist/log its nonce.
let latestHandoff: { attempt: string | SignIn; nonce: string; promise: Promise<void> } | null = null;
export function completeSsoHandoff(input: Handoff): Promise<void> {
  if (!input.nonce) return Promise.reject(new SsoFailure('callback-read', 'missing_callback_nonce'));
  const attempt = input.signIn.id || input.signIn;
  if (latestHandoff?.attempt === attempt) {
    if (latestHandoff.nonce !== input.nonce) {
      return Promise.reject(new SsoFailure('callback-read', 'callback_nonce_mismatch'));
    }
    return latestHandoff.promise;
  }
  const promise = verifyAndActivate(input);
  latestHandoff = { attempt, nonce: input.nonce, promise };
  return promise;
}
async function verifyAndActivate(input: Handoff) {
  let stage: SsoStage = 'session-verification';
  try {
    await input.signIn.reload({ rotatingTokenNonce: input.nonce });
    let sessionId = input.signIn.createdSessionId;
    if (input.signIn.firstFactorVerification.status === 'transferable') {
      stage = 'account-completion';
      await input.signUp.create({ transfer: true });
      sessionId = input.signUp.createdSessionId;
    }
    stage = 'session-completion';
    if (!sessionId) throw new SsoFailure(stage, 'additional_verification_required');
    stage = 'session-activation';
    await input.activate(sessionId);
  } catch (error) {
    throw error instanceof SsoFailure ? error : new SsoFailure(stage, clerkErrorCode(error));
  }
}
/**
 * Same legacy-resource/WebBrowser boundaries as the installed Clerk useSSO
 * implementation, made explicit so exceptions carry their actual failed stage.
 * No credentials, callback URL, nonce, email or session ID enters diagnostics.
 */
export async function runStagedSso(input: {
  ready: boolean; strategy: 'oauth_apple' | 'oauth_google'; signIn?: SignIn;
  signUp?: SignUp; redirect: () => string;
  open: (url: string, redirect: string) => Promise<{ type: string; url?: string }>;
  activate: (sessionId: string) => Promise<unknown>;
}) {
  let stage: SsoStage = 'readiness';
  try {
    if (!input.ready || !input.signIn || !input.signUp) throw new SsoFailure(stage, 'auth_not_ready');
    stage = 'callback-configuration';
    const redirect = input.redirect();
    stage = 'provider-request';
    await input.signIn.create({ strategy: input.strategy, redirectUrl: redirect });
    stage = 'provider-url';
    const verification = input.signIn.firstFactorVerification.externalVerificationRedirectURL;
    if (!verification) throw new SsoFailure(stage, 'missing_provider_url');
    stage = 'browser-return';
    const result = await input.open(verification.toString(), redirect);
    if (result.type !== 'success' || !result.url) throw new SsoFailure(stage, result.type || 'missing_callback');
    stage = 'callback-read';
    const nonce = new URL(result.url).searchParams.get('rotating_token_nonce') ?? '';
    await completeSsoHandoff({ signIn: input.signIn, signUp: input.signUp, nonce, activate: input.activate });
  } catch (error) {
    throw error instanceof SsoFailure ? error : new SsoFailure(stage, clerkErrorCode(error));
  }
}
