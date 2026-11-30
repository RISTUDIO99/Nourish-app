import { runMigrations } from 'stripe-replit-sync';
import { getStripeSync } from "./stripeClient.js";
import { ensureOrdersTable } from "./storage.js";
import app from "./app.js";
import { logger } from "./lib/logger.js";

async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    logger.warn('DATABASE_URL not set — skipping Stripe init');
    return;
  }

  // Step 1: ensure our own orders table exists
  try {
    await ensureOrdersTable();
    logger.info('Orders table ready');
  } catch (err: any) {
    logger.warn({ msg: err.message }, 'Could not create orders table');
  }

  // Step 3: run stripe-replit-sync schema migrations (best-effort)
  try {
    logger.info('Running Stripe schema migrations...');
    await runMigrations({ databaseUrl });
    logger.info('Stripe schema migrations complete');
  } catch (err: any) {
    logger.warn({ msg: err.message }, 'Stripe schema migrations failed (non-fatal)');
  }

  // Step 4: set up webhook + backfill in background (non-blocking)
  getStripeSync()
    .then(async (sync) => {
      const webhookBaseUrl = `https://${process.env.REPLIT_DOMAINS?.split(',')[0]}`;
      await sync.findOrCreateManagedWebhook(`${webhookBaseUrl}/api/stripe/webhook`);
      logger.info('Stripe webhook configured');
      sync.syncBackfill()
        .then(() => logger.info('Stripe backfill complete'))
        .catch((err) => logger.error({ err }, 'Stripe backfill error'));
    })
    .catch((err) => logger.warn({ msg: err.message }, 'StripeSync setup skipped'));
}

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

// Owner-access preview checks do not need billing setup. This opt-out is
// development-only; publishing keeps the existing startup behavior unchanged.
if (process.env.NODE_ENV === "development" && process.env.SKIP_OPTIONAL_STRIPE_STARTUP === "1") {
  logger.info("Optional Stripe startup skipped for development verification");
} else {
  await initStripe();
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
