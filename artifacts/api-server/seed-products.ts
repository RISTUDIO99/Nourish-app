/**
 * Run once after connecting Stripe:
 *   pnpm --filter @workspace/api-server exec tsx seed-products.ts
 *
 * Creates the three Nourish products and one-time prices in Stripe.
 * Idempotent — safe to run multiple times.
 */
import { getUncachableStripeClient } from './src/stripeClient.js';

const PLANS = [
  {
    name: 'Nourish Starter',
    description: 'The complete anti-inflammatory meal plan: 3 meal plans, digital recipe book, grocery lists, and science notes.',
    amount: 4000,
  },
  {
    name: 'Nourish Plan + Video',
    description: 'Everything in Starter plus a full video guide walking you through the approach from start to finish.',
    amount: 5000,
  },
  {
    name: 'Nourish Full Support',
    description: 'Complete digital toolkit plus 3 personalised consultant strategy calls and 10 email responses over 90 days.',
    amount: 9700,
  },
];

async function seed() {
  const stripe = await getUncachableStripeClient();

  for (const plan of PLANS) {
    const existing = await stripe.products.search({
      query: `name:'${plan.name}' AND active:'true'`,
    });

    if (existing.data.length > 0) {
      const product = existing.data[0];
      const prices = await stripe.prices.list({ product: product.id, active: true });
      console.log(`✓ ${plan.name} already exists — price ID: ${prices.data[0]?.id}`);
      continue;
    }

    const product = await stripe.products.create({
      name: plan.name,
      description: plan.description,
    });

    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: plan.amount,
      currency: 'usd',
    });

    console.log(`✓ Created ${plan.name} — price ID: ${price.id}`);
  }

  console.log('\nAll products seeded. Webhooks will sync them to your database automatically.');
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
