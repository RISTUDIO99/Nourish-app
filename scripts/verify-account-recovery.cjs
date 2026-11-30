/* Development-only, email-free proof. Never run against a production Clerk tenant.
 * Creates one retained synthetic +clerk_test account; no member account is touched.
 * Passwords/testing tokens exist only in runtime memory and are never printed.
 */
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const { clerkSetup, setupClerkTestingToken } = require('@clerk/testing/playwright');
const { clerkClient } = require(require.resolve('@clerk/express', {
  paths: [path.resolve(__dirname, '../../api-server')],
}));

async function main() {
  if (!process.env.CLERK_SECRET_KEY?.startsWith('sk_test_') ||
      !process.env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_') ||
      process.env.NODE_ENV === 'production') {
    throw new Error('This proof requires development Clerk credentials; no account was created.');
  }
  if (!process.env.REPLIT_EXPO_DEV_DOMAIN) throw new Error('Development Expo host is required.');
  const base = `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`;
  await clerkSetup();
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || '/repl/tools/bin/chromium',
    headless: true, args: ['--no-sandbox'],
  });
  const steps = [];
  const apiTrace = [];
  let user;
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 402, height: 874 } });
    await setupClerkTestingToken({ page });
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    page.on('response', async response => {
      const endpoint = new URL(response.url()).pathname;
      if (!endpoint.includes('/sign_ins')) return;
      const data = await response.json().catch(() => ({}));
      const signIn = data.response || data;
      apiTrace.push({
        endpoint: endpoint.replace(/\/sign_ins\/[^/]+/, '/sign_ins/:id'),
        http: response.status(), status: signIn.status,
        first: signIn.first_factor_verification?.status,
        second: signIn.second_factor_verification?.status,
        sessionCreated: !!signIn.created_session_id,
        codes: (data.errors || []).map(error => error.code),
      });
    });

    // +clerk_test addresses use Clerk test-mode OTP and do not deliver mail.
    const email = `nourish-recovery-${Date.now()}+clerk_test@example.com`;
    const oldPassword = `Before!${randomBytes(18).toString('base64url')}`;
    const newPassword = `After!${randomBytes(18).toString('base64url')}`;
    user = await clerkClient.users.createUser({ emailAddress: [email], password: oldPassword });
    steps.push('Created one development-only synthetic test account; no real-member account changed.');

    await page.goto(`${base}/sign-in`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('forgot-password').waitFor({ timeout: 30_000 });
    steps.push('Sign-in screen rendered with the visible Forgot password entry.');
    await page.getByTestId('forgot-password').click();
    await page.getByTestId('reset-email').fill(email);
    await page.getByTestId('reset-send').click();
    await page.getByTestId('reset-code').waitFor({ timeout: 20_000 });
    steps.push('Forgot password → email → Clerk reset-code request accepted in test mode.');
    await page.getByTestId('reset-code').fill('424242');
    await page.getByTestId('reset-verify').click();
    await page.getByTestId('reset-password').waitFor({ timeout: 20_000 });
    assert.ok(apiTrace.some(entry => entry.status === 'needs_new_password' && entry.http === 200));
    steps.push('Clerk accepted the test-mode email code and opened new-password entry.');
    await page.getByTestId('reset-password').fill(newPassword);
    await page.getByTestId('reset-confirm').fill(newPassword);
    await page.getByTestId('reset-complete').click();
    await page.waitForFunction(id => window.Clerk?.user?.id === id && window.Clerk?.session?.status === 'active', user.id, { timeout: 30_000 });
    assert.ok(apiTrace.some(entry => entry.status === 'complete' && entry.http === 200 && entry.sessionCreated));
    assert.ok(!apiTrace.some(entry => entry.codes.includes('session_exists')));
    assert.equal(apiTrace.filter(entry => entry.endpoint === '/v1/client/sign_ins').length, 1,
      'Recovery must activate its own session, not start another sign-in.');
    // Expo's rendered navigation does not expose the assumed "tab" role.
    // Assert a unique, stable section of the authenticated Today screen instead.
    await page.getByText('Your daily path', { exact: true }).waitFor({ timeout: 20_000 });
    assert.equal(errors.length, 0, 'The walkthrough must not produce unhandled browser exceptions.');
    steps.push('New password accepted; Clerk activated the reset-created session for the synthetic account; Today rendered without a second sign-in or session_exists.');
    await page.screenshot({ path: '/tmp/nourish-account-recovery-proof.png' });
    // Library has its own bounded, flag-observing proof after recovery succeeds.
    await page.evaluate(() => window.Clerk.signOut());
    steps.push('Signed out the synthetic verification session. Synthetic account retained; no account or content deleted.');
    console.log(JSON.stringify({ result: 'PASS', steps, apiTrace, limits: [
      'Development web walkthrough only, not a native iPhone or installed-app test.',
      'Test-mode OTP proves the Clerk reset protocol, not real email delivery.',
      'Library content readiness is checked separately by verify-library-readiness.cjs.',
    ] }, null, 2));
  } catch (error) {
    const visibleState = page ? await page.evaluate(() => ({
      path: location.pathname,
      text: document.body.innerText.slice(-1500).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[test email]'),
      status: window.Clerk?.client?.signIn?.status,
      active: window.Clerk?.session?.status,
    })).catch(() => null) : null;
    // Do not dump request/response objects or credentials on a failed proof.
    console.error(JSON.stringify({
      result: 'STOP', completedSteps: steps, apiTrace, visibleState, syntheticAccountRetained: !!user,
      failure: error instanceof Error ? error.message.split('\n').slice(0, 3).join(' ') : 'Unknown verification failure',
    }, null, 2));
    process.exitCode = 1;
  } finally { await browser.close(); }
}
main().catch(() => { console.error('STOP: verification setup failed; no credential details logged.'); process.exitCode = 1; });
