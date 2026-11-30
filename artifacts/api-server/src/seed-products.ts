import { getUncachableStripeClient } from './stripeClient.js';

const PRODUCTS = [
  {
    name: 'Nourish Starter',
    description: 'Complete anti-inflammatory meal plan PDF guide for managing RA through food.',
    amount: 4000,
  },
  {
    name: 'Nourish Plan + Video',
    description: 'Meal plan guide plus video walkthroughs explaining the science and recipes.',
    amount: 5000,
  },
  {
    name: 'Nourish Full Support',
    description: 'Everything in Plan + Video plus 1-on-1 email coaching support from the founder.',
    amount: 9700,
  },
];

async function seed() {
  console.log('Connecting to Stripe...');
  const stripe = await getUncachableStripeClient();

  const existing = await stripe.products.list({ active: true, limit: 100 });
  const existingNames = new Set(existing.data.map((p) => p.name));

  for (const product of PRODUCTS) {
    if (existingNames.has(product.name)) {
      console.log(`✓ Already exists: ${product.name}`);
      continue;
    }

    const created = await stripe.products.create({
      name: product.name,
      description: product.description,
    });

    const price = await stripe.prices.create({
      product: created.id,
      unit_amount: product.amount,
      currency: 'usd',
    });

    console.log(`✅ Created: ${product.name} → price ${price.id} ($${product.amount / 100})`);
  }

  console.log('\nDone! All Nourish products are seeded in Stripe.');
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
