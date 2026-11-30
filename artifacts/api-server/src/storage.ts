import { query } from './lib/db.js';

export async function ensureOrdersTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS nourish_orders (
      id SERIAL PRIMARY KEY,
      session_id TEXT UNIQUE NOT NULL,
      price_id TEXT,
      email TEXT,
      plan TEXT,
      amount_total INTEGER,
      fulfilled_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await query(`
    ALTER TABLE nourish_orders ADD COLUMN IF NOT EXISTS fulfilled_at TIMESTAMP
  `).catch(() => {});
}

export async function listProductsWithPrices() {
  const result = await query(`
    SELECT
      p.id as product_id,
      p.name as product_name,
      p.description as product_description,
      p.metadata as product_metadata,
      pr.id as price_id,
      pr.unit_amount,
      pr.currency
    FROM stripe.products p
    LEFT JOIN stripe.prices pr ON pr.product = p.id AND pr.active = true
    WHERE p.active = true
    ORDER BY pr.unit_amount ASC
  `);
  return result.rows;
}

export async function getPriceIdForPlan(plan: string): Promise<string | null> {
  const planNameMap: Record<string, string> = {
    starter: 'Nourish Starter',
    'plan-video': 'Nourish Plan + Video',
    'full-support': 'Nourish Full Support',
  };

  const productName = planNameMap[plan];
  if (!productName) return null;

  const result = await query(
    `SELECT pr.id as price_id
     FROM stripe.products p
     JOIN stripe.prices pr ON pr.product = p.id AND pr.active = true
     WHERE p.active = true AND p.name = $1
     LIMIT 1`,
    [productName]
  );

  return (result.rows[0]?.price_id as string) ?? null;
}

export async function saveOrder(data: {
  sessionId: string;
  priceId?: string;
  email?: string;
  plan?: string;
  amountTotal?: number;
}) {
  await query(
    `INSERT INTO nourish_orders (session_id, price_id, email, plan, amount_total)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (session_id) DO NOTHING`,
    [data.sessionId, data.priceId ?? null, data.email ?? null, data.plan ?? null, data.amountTotal ?? 0]
  );
}

/**
 * Atomically marks an order as fulfilled and returns whether this is the FIRST
 * time it has been fulfilled. If fulfilled_at was already set, returns false
 * (the delivery already happened — do not send again).
 */
export async function fulfillOrderOnce(sessionId: string): Promise<boolean> {
  const result = await query(
    `UPDATE nourish_orders
     SET fulfilled_at = NOW()
     WHERE session_id = $1
       AND fulfilled_at IS NULL
     RETURNING id`,
    [sessionId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function getOrder(sessionId: string) {
  const result = await query(
    `SELECT * FROM nourish_orders WHERE session_id = $1 LIMIT 1`,
    [sessionId]
  );
  return result.rows[0] ?? null;
}
