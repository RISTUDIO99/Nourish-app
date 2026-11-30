/* One development-only Library visit, using the retained synthetic recovery fixture.
 * Read-only React context observation; no application instrumentation or auth patch.
 * Test credentials stay in memory. No email or account deletion.
 */
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { clerkSetup, setupClerkTestingToken } = require('@clerk/testing/playwright');
const { clerkClient } = require(require.resolve('@clerk/express', {
  paths: [path.resolve(__dirname, '../../api-server')],
}));

async function main() {
  if (!process.env.CLERK_SECRET_KEY?.startsWith('sk_test_') ||
      !process.env.CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_') ||
      process.env.NODE_ENV === 'production' || !process.env.REPLIT_EXPO_DEV_DOMAIN) {
    throw new Error('Development-only proof guard failed.');
  }
  await clerkSetup();
  const { data } = await clerkClient.users.getUserList({
    query: 'nourish-recovery-', orderBy: '-created_at', limit: 1,
  });
  const fixture = data[0];
  if (!fixture || fixture.emailAddresses.length !== 1 ||
      !/^nourish-recovery-\d+\+clerk_test@example\.com$/.test(fixture.emailAddresses[0].emailAddress) ||
      Date.now() - fixture.createdAt > 15 * 60_000) {
    throw new Error('Recent retained synthetic recovery account could not be verified.');
  }
  const ticket = await clerkClient.signInTokens.createSignInToken({
    userId: fixture.id, expiresInSeconds: 60,
  });
  const browser = await chromium.launch({
    executablePath: '/repl/tools/bin/chromium', headless: true, args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 402, height: 874 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.name));
  let report = { result: 'STOP', stage: 'synthetic fixture authentication' };
  try {
    await setupClerkTestingToken({ page });
    const base = `https://${process.env.REPLIT_EXPO_DEV_DOMAIN}`;
    await page.goto(`${base}/sign-in`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Clerk?.loaded, null, { timeout: 30_000 });
    await page.evaluate(async token => {
      const signIn = await window.Clerk.client.signIn.create({ strategy: 'ticket', ticket: token });
      if (signIn.status !== 'complete' || !signIn.createdSessionId) throw new Error('Fixture ticket incomplete.');
      await window.Clerk.setActive({ session: signIn.createdSessionId });
    }, ticket.token);
    report.stage = 'one Library visit / 45-second readiness bound';
    await page.goto(`${base}/library`, { waitUntil: 'domcontentloaded' });
    // Observe the currently committed tree, not a stale alternate attached to a DOM node.
    // Only booleans/counts are extracted; context records/identifiers are never logged.
    const settled = await page.waitForFunction(() => {
      const root = document.getElementById('root');
      const key = root && Object.keys(root).find(name => name.startsWith('__reactContainer$'));
      const container = key && root[key];
      const current = container?.stateNode?.current ?? container;
      let workspace;
      const pending = current ? [current] : [];
      while (pending.length) {
        const fiber = pending.pop();
        const name = fiber.type?.displayName || fiber.type?.name;
        if (name === 'PlanWorkspace') { workspace = fiber; break; }
        if (fiber.sibling) pending.push(fiber.sibling);
        if (fiber.child) pending.push(fiber.child);
      }
      const values = [];
      for (let dependency = workspace?.dependencies?.firstContext; dependency; dependency = dependency.next) {
        if (dependency.memoizedValue && typeof dependency.memoizedValue === 'object') {
          values.push(dependency.memoizedValue);
        }
      }
      const duo = values.find(value => typeof value.loaded === 'boolean' && 'legacy' in value && 'state' in value);
      const subscription = values.find(value => typeof value.isLoading === 'boolean' && 'access' in value);
      const trial = values.find(value => typeof value.isLoading === 'boolean' && 'daysRemaining' in value && 'isActive' in value);
      const observation = { flagsAvailable: !!(duo && subscription && trial) };
      if (observation.flagsAvailable) {
        observation.loaded = duo.loaded;
        observation.error = !!duo.error;
        observation.workspaceLoading = !duo.loaded && !duo.error;
        observation.subLoading = subscription.isLoading;
        observation.trialLoading = trial.isLoading;
        observation.loading = observation.workspaceLoading || observation.subLoading || observation.trialLoading;
      }
      const list = document.querySelector('[data-testid="duo-plan-list"]');
      const empty = document.body.innerText.includes('The library is empty right now');
      observation.terminal = list ? 'list' : empty ? 'empty' : null;
      observation.rows = document.querySelectorAll('[data-testid^="duo-row-"]').length;
      const history = window.__nourishLibraryReadiness ??= [];
      const signature = JSON.stringify(observation);
      if (!history.length || history[history.length - 1].signature !== signature) {
        history.push({ ...observation, atMs: Math.round(performance.now()), signature });
      }
      return observation.flagsAvailable && !observation.loading && observation.terminal ? observation : false;
    }, null, { timeout: 45_000, polling: 200 });
    const terminal = await settled.jsonValue();
    const auth = await page.evaluate(id => ({
      path: location.pathname, ready: window.Clerk?.loaded === true,
      active: window.Clerk?.session?.status === 'active', fixtureMatches: window.Clerk?.user?.id === id,
    }), fixture.id);
    if (auth.path !== '/library' || !auth.ready || !auth.active || !auth.fixtureMatches || pageErrors.length) {
      throw new Error('Library authentication/render assertion failed.');
    }
    await page.screenshot({ path: '/tmp/nourish-library-content-ready.png' });
    report = { result: 'PASS', auth, terminal };
  } catch (error) {
    report.failure = error.name;
  } finally {
    report.transitions = await page.evaluate(() => (window.__nourishLibraryReadiness || [])
      .map(({ signature, ...sample }) => sample)).catch(() => []);
    report.pageErrors = pageErrors;
    report.sessionSignedOut = await page.evaluate(async () => {
      if (window.Clerk?.session) await window.Clerk.signOut();
      return !window.Clerk?.session;
    }).catch(() => false);
    report.fixtureRetained = true;
    console.log(JSON.stringify(report, null, 2));
    if (report.result !== 'PASS') process.exitCode = 1;
    await browser.close();
  }
}
main().catch(() => { console.error('STOP: Library proof setup failed; credentials not logged.'); process.exitCode = 1; });
