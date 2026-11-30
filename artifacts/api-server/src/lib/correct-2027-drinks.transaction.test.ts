import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { ContentCollectionRow } from "@workspace/db";
import type { ApprovedDrinkCorrection } from "./correct-2027-drinks.js";
import { newYorkMonthBoundaries } from "./new-york-month-boundaries.js";
import {
  draftFingerprint,
  executeApprovedDrinkCorrectionTransaction,
} from "../routes/content.js";

const { Client } = pg;
const bundlePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../release-artifacts/drinks-2027/drinks-bundle.json",
);
const bundle = JSON.parse(readFileSync(bundlePath, "utf8")) as {
  months: Array<{ month: string; drinks: [Record<string, unknown>, Record<string, unknown>] }>;
};
const january = newYorkMonthBoundaries("2027-01");
if (!january) throw new Error("January 2027 boundaries are missing.");

// This release-specific correction is deliberately unavailable once January begins.
const stillFuture = Date.now() < january.startsAt.getTime();
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for isolated PostgreSQL transaction tests.");

async function isolatedClient() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  // Every unqualified content_collections reference in the production transaction
  // resolves to this session-local temporary table. No real collection is writable.
  await client.query(`
    CREATE TEMP TABLE content_collections (
      id text PRIMARY KEY,
      title text NOT NULL,
      description text NOT NULL,
      starts_at timestamptz NOT NULL,
      ends_at timestamptz NOT NULL,
      meals jsonb NOT NULL,
      status text NOT NULL,
      created_at timestamptz NOT NULL,
      approved_at timestamptz
    ) ON COMMIT PRESERVE ROWS
  `);
  const shadow = await client.query("SELECT to_regclass('pg_temp.content_collections') AS table_name");
  assert.ok(shadow.rows[0].table_name, "Correction tests must use a temporary table.");
  return client;
}

async function seed(client: pg.Client) {
  const corrections: ApprovedDrinkCorrection[] = [];
  for (const { month, drinks } of bundle.months) {
    const bounds = newYorkMonthBoundaries(month);
    if (!bounds) throw new Error(`Missing boundaries for ${month}`);
    const plans = Array.from({ length: 3 }, (_, index) => ({
      ...structuredClone(drinks[0]),
      id: `isolated-plan-${month}-${index}`,
      category: "plan",
      title: `Unchanged plan ${index}`,
      description: `This ${month} plan must remain untouched.`,
    }));
    const originals = drinks.map((drink) => ({
      ...structuredClone(drink),
      title: `Original ${drink.title}`,
      description: `Original claim text for ${month}.\nBenefits:\n- The claims must be removed.`,
    }));
    const meals = [plans[0], originals[0], plans[1], originals[1], plans[2]];
    const id = `isolated-collection-${month}`;
    await client.query(
      `INSERT INTO content_collections
        (id, title, description, starts_at, ends_at, meals, status, created_at, approved_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'approved', $7, $7)`,
      [id, `Collection ${month}`, `Metadata ${month}`, bounds.startsAt, bounds.endsAt,
        JSON.stringify(meals), new Date("2026-09-01T00:00:00Z")],
    );
    const row = await client.query(
      `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
              meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
         FROM content_collections WHERE id = $1`,
      [id],
    );
    corrections.push({
      id,
      expectedFingerprint: draftFingerprint(row.rows[0] as ContentCollectionRow),
      drinks,
    });
  }
  assert.equal(corrections.length, 12);
  return corrections;
}

async function snapshot(client: pg.Client) {
  const rows = await client.query(
    `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
            meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
       FROM content_collections ORDER BY starts_at`,
  );
  return rows.rows as ContentCollectionRow[];
}

test("isolated PostgreSQL transaction corrects all twelve months without touching plans, images, nutrition, quantities or schedules",
  { skip: !stillFuture },
  async () => {
    const client = await isolatedClient();
    try {
      const corrections = await seed(client);
      const before = await snapshot(client);
      const result = await executeApprovedDrinkCorrectionTransaction(client, corrections);
      assert.equal(result.status, 200);
      assert.equal((result.body.collections as unknown[]).length, 12);
      const after = await snapshot(client);
      assert.equal(after.length, 12);
      for (let i = 0; i < 12; i++) {
        const original = before[i], corrected = after[i];
        assert.deepEqual(
          { ...corrected, meals: undefined },
          { ...original, meals: undefined },
          "Collection metadata, approval and publication window must not change.",
        );
        const oldMeals = original.meals as Array<Record<string, unknown>>;
        const newMeals = corrected.meals as Array<Record<string, unknown>>;
        assert.deepEqual(newMeals.map((meal) => meal.id), oldMeals.map((meal) => meal.id));
        for (let j = 0; j < 5; j++) {
          if (oldMeals[j].category === "plan") {
            assert.deepEqual(newMeals[j], oldMeals[j]);
          } else {
            const approved = corrections[i].drinks[oldMeals[j].category === "smoothie" ? 0 : 1];
            assert.deepEqual(newMeals[j], approved);
            assert.equal(newMeals[j].image, oldMeals[j].image);
            assert.deepEqual(newMeals[j].nutrition, oldMeals[j].nutrition);
            assert.deepEqual(
              (newMeals[j].ingredients as Array<{ amount: number }>).map(({ amount }) => amount),
              (oldMeals[j].ingredients as Array<{ amount: number }>).map(({ amount }) => amount),
            );
          }
        }
      }
    } finally {
      await client.end();
    }
  });

test("a database failure on the twelfth update rolls back the eleven earlier updates",
  { skip: !stillFuture },
  async () => {
    const client = await isolatedClient();
    try {
      const corrections = await seed(client);
      const before = await snapshot(client);
      await client.query(`
        CREATE FUNCTION pg_temp.reject_december_correction() RETURNS trigger AS $$
        BEGIN
          IF NEW.id = 'isolated-collection-2027-12' THEN
            RAISE EXCEPTION 'isolated final-row failure';
          END IF;
          RETURN NEW;
        END
        $$ LANGUAGE plpgsql
      `);
      await client.query(`
        CREATE TRIGGER reject_december_correction
        BEFORE UPDATE ON content_collections FOR EACH ROW
        EXECUTE FUNCTION pg_temp.reject_december_correction()
      `);
      await assert.rejects(
        executeApprovedDrinkCorrectionTransaction(client, corrections),
        /isolated final-row failure/,
      );
      assert.deepEqual(await snapshot(client), before, "No earlier month may remain corrected.");
    } finally {
      await client.end();
    }
  });

test("a stale collection fingerprint rejects the entire batch without changing any row",
  { skip: !stillFuture },
  async () => {
    const client = await isolatedClient();
    try {
      const corrections = await seed(client);
      await client.query(
        "UPDATE content_collections SET description = $1 WHERE id = $2",
        ["Concurrent owner edit", "isolated-collection-2027-12"],
      );
      const before = await snapshot(client);
      const result = await executeApprovedDrinkCorrectionTransaction(client, corrections);
      assert.equal(result.status, 409);
      assert.match(String(result.body.error), /changed since it was reviewed/);
      assert.deepEqual(await snapshot(client), before);
    } finally {
      await client.end();
    }
  });

test("the correction waits for the same advisory lock used by approval",
  { skip: !stillFuture },
  async () => {
    const holder = await isolatedClient();
    const client = await isolatedClient();
    try {
      const corrections = await seed(client);
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock($1::bigint)", [741928603]);
      let finished = false;
      const pending = executeApprovedDrinkCorrectionTransaction(client, corrections)
        .finally(() => { finished = true; });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(finished, false, "The correction should wait for approval's transaction lock.");
      await holder.query("ROLLBACK");
      assert.equal((await pending).status, 200);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      await Promise.all([holder.end(), client.end()]);
    }
  });