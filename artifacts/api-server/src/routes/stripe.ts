import { Router, type IRouter } from 'express';
import { getUncachableStripeClient } from '../stripeClient.js';
import { listProductsWithPrices, getPriceIdForPlan, saveOrder, fulfillOrderOnce, getOrder } from '../storage.js';
import { logger } from '../lib/logger.js';

const router: IRouter = Router();

router.get('/products', async (_req, res) => {
  try {
    const stripe = await getUncachableStripeClient();
    const [products, prices] = await Promise.all([
      stripe.products.list({ active: true, limit: 100 }),
      stripe.prices.list({ active: true, limit: 100 }),
    ]);

    const pricesByProduct = new Map<string, any[]>();
    for (const price of prices.data) {
      const productId = typeof price.product === 'string' ? price.product : price.product.id;
      if (!pricesByProduct.has(productId)) pricesByProduct.set(productId, []);
      pricesByProduct.get(productId)!.push({
        id: price.id,
        unit_amount: price.unit_amount,
        currency: price.currency,
      });
    }

    const data = products.data
      .filter((p) => p.name.startsWith('Nourish'))
      .map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        metadata: p.metadata,
        prices: (pricesByProduct.get(p.id) ?? []).sort(
          (a, b) => (a.unit_amount ?? 0) - (b.unit_amount ?? 0)
        ),
      }))
      .sort((a, b) => (a.prices[0]?.unit_amount ?? 0) - (b.prices[0]?.unit_amount ?? 0));

    res.json({ data });
  } catch (err: any) {
    logger.error({ err }, 'Failed to list products');
    res.status(500).json({ error: 'Could not load products' });
  }
});

const PLAN_NAME_MAP: Record<string, string> = {
  starter: 'Nourish Starter',
  'plan-video': 'Nourish Plan + Video',
  'full-support': 'Nourish Full Support',
};

async function resolvePriceId(stripe: import('stripe').default, plan: string): Promise<string | null> {
  // Try DB first (fast path — populated after sync backfill)
  try {
    const priceId = await getPriceIdForPlan(plan);
    if (priceId) return priceId;
  } catch (_) {}

  // Fall back to live Stripe API using list() — no search-index delay
  const name = PLAN_NAME_MAP[plan];
  if (!name) return null;

  let cursor: string | undefined;
  while (true) {
    const page = await stripe.products.list({
      active: true,
      limit: 100,
      ...(cursor ? { starting_after: cursor } : {}),
    });
    const match = page.data.find((p) => p.name === name);
    if (match) {
      const prices = await stripe.prices.list({ product: match.id, active: true, limit: 1 });
      return prices.data[0]?.id ?? null;
    }
    if (!page.has_more) break;
    cursor = page.data[page.data.length - 1]?.id;
  }
  return null;
}

router.post('/checkout', async (req, res) => {
  const { plan } = req.body as { plan: string };

  if (!plan || !PLAN_NAME_MAP[plan]) {
    return res.status(400).json({ error: `Invalid plan "${plan}". Must be one of: starter, plan-video, full-support.` });
  }

  try {
    const stripe = await getUncachableStripeClient();
    const priceId = await resolvePriceId(stripe, plan);

    if (!priceId) {
      return res.status(404).json({
        error: `No Stripe price found for plan "${plan}". Products may not be seeded yet — contact support.`,
      });
    }

    const host = req.headers.origin ?? `${req.protocol}://${req.get('host')}`;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'payment',
      success_url: `${host}/success?session_id={CHECKOUT_SESSION_ID}&plan=${encodeURIComponent(plan)}`,
      cancel_url: `${host}/#pricing`,
      allow_promotion_codes: true,
      metadata: { plan },
    });

    return res.json({ url: session.url });
  } catch (err: any) {
    logger.error({ err }, 'Checkout session creation failed');
    return res.status(500).json({ error: err.message ?? 'Could not create checkout session.' });
  }
});

router.get('/checkout/verify', async (req, res) => {
  const { session_id } = req.query as { session_id: string };

  if (!session_id) {
    return res.status(400).json({ error: 'session_id required' });
  }

  try {
    const stripe = await getUncachableStripeClient();
    const session = await stripe.checkout.sessions.retrieve(session_id, {
      expand: ['line_items'],
    });

    if (session.payment_status !== 'paid') {
      return res.status(402).json({ status: 'unpaid' });
    }

    // 1. Upsert the order record (idempotent — ignores duplicates)
    await saveOrder({
      sessionId: session.id,
      priceId: session.line_items?.data?.[0]?.price?.id ?? undefined,
      email: session.customer_details?.email ?? undefined,
      plan: session.metadata?.plan ?? undefined,
      amountTotal: session.amount_total ?? 0,
    }).catch((err) => logger.warn({ err }, 'saveOrder warning'));

    // 2. Atomically claim the one-time fulfillment slot.
    //    Returns true only on the FIRST call — subsequent calls return false.
    const firstDelivery = await fulfillOrderOnce(session.id);

    const order = await getOrder(session.id);

    return res.json({
      status: 'paid',
      firstDelivery,
      plan: order?.plan ?? session.metadata?.plan,
      email: order?.email ?? session.customer_details?.email,
      fulfilledAt: order?.fulfilled_at ?? null,
    });
  } catch (err: any) {
    logger.error({ err }, 'Verify session failed');
    return res.status(500).json({ error: 'Could not verify session' });
  }
});

export default router;
