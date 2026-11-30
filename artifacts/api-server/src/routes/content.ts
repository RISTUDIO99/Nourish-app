import { getAuth } from "@clerk/express";
import { isOwnerAccount } from "../lib/owner-access.js";
import {
  ApproveContentCollectionParams,
  ApproveContentCollectionResponse,
  ApproveContentCollectionsBatchBody,
  ApproveContentCollectionsBatchResponse,
  CorrectApproved2027DrinksBody,
  CorrectApproved2027DrinksResponse,
  CreateContentCollectionBody,
  DeleteContentCollectionParams,
  GetContentFeedResponse,
  ListContentCollectionsResponse,
  UpdateContentCollectionBody,
  UpdateContentCollectionParams,
  UpdateContentCollectionResponse,
} from "@workspace/api-zod";
import { createHash, randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import type { PoolClient } from "pg";
import type { ContentCollectionRow } from "@workspace/db";
import { pool, query } from "../lib/db.js";
import {
  matchesExactNewYorkMonthInterval,
  newYorkMonthBoundaries,
} from "../lib/new-york-month-boundaries.js";
import { fingerprintReviewedDrink, REVIEWED_2027_DRINKS } from "../lib/reviewed-2027-drinks.js";
import {
  prepareApprovedCollectionDrinkCorrection,
  validateCorrectionBodyShape,
  validateCorrectionRequest,
  type ApprovedDrinkCorrection,
} from "../lib/correct-2027-drinks.js";

const router: IRouter = Router();

// IDs are kept in sync with the bundled evergreen meal IDs in
// artifacts/nourish-mobile/constants/meals.ts.
const EVERGREEN_MEAL_IDS = new Set([
  "golden-salmon-bowl",
  "comforting-lentil-soup",
  "lemon-herb-traybake",
  "ginger-chicken-rice-bowl",
  "gentle-chickpea-curry",
  "mediterranean-quinoa-plate",
  "white-bean-herb-stew",
  "turkey-sweet-potato-skillet",
  "sesame-tofu-vegetable-bowl",
  "walnut-pesto-wholegrain-pasta",
  "berry-chia-smoothie",
  "green-ginger-smoothie",
  "mango-turmeric-smoothie",
  "peach-oat-smoothie",
  "pineapple-flax-smoothie",
  "cucumber-mint-tonic",
  "golden-oat-latte",
  "cherry-kefir-cooler",
]);

type CollectionInput = {
  title: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  meals: Array<{ id: string; [key: string]: unknown }>;
};

function requireOwner(req: Parameters<typeof getAuth>[0]): 401 | 403 | null {
  const userId = getAuth(req).userId;
  if (!userId) return 401;
  if (!isOwnerAccount(userId)) return 403;
  return null;
}

function parseMeals(value: ContentCollectionRow["meals"]) {
  return typeof value === "string" ? JSON.parse(value) : value;
}

function toCollection(row: ContentCollectionRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    meals: parseMeals(row.meals),
    status: row.status,
  };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stable(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function draftFingerprint(row: ContentCollectionRow) {
  const { title, description, startsAt, endsAt, meals, status } = toCollection(row);
  return `sha256:${createHash("sha256").update(stable({ title, description, startsAt, endsAt, meals, status })).digest("hex")}`;
}

function validInterval(input: CollectionInput): boolean {
  return input.startsAt.getTime() < input.endsAt.getTime();
}

function duplicateMealIds(meals: CollectionInput["meals"]): boolean {
  const ids = meals.map(({ id }) => id);
  return new Set(ids).size !== ids.length;
}

function invalidEvergreenId(meals: CollectionInput["meals"]): boolean {
  return meals.some(({ id }) => EVERGREEN_MEAL_IDS.has(id));
}

function rejectAdminRequest(req: Parameters<typeof getAuth>[0], res: any): boolean {
  const status = requireOwner(req);
  if (status === null) return false;
  res.status(status).json({ error: status === 401 ? "Unauthorized" : "Owner access required" });
  return true;
}

router.get("/content/feed", async (_req, res): Promise<void> => {
  const clock = await query("SELECT CURRENT_TIMESTAMP AS server_now");
  const serverNow = new Date(clock.rows[0].server_now);
  const result = await query(
    `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
            meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
       FROM content_collections
      WHERE status = 'approved'
      ORDER BY starts_at DESC`,
  );
  const approved = (result.rows as ContentCollectionRow[]).map(toCollection);
  const featured = approved.find((collection) => {
    const startsAt = new Date(collection.startsAt).getTime();
    const endsAt = new Date(collection.endsAt).getTime();
    return startsAt <= serverNow.getTime() && serverNow.getTime() < endsAt;
  }) ?? null;
  const archive = approved.filter(
    (collection) => new Date(collection.endsAt).getTime() <= serverNow.getTime(),
  );
  res.setHeader("Cache-Control", "no-store");
  res.json(GetContentFeedResponse.parse({
    serverNow: serverNow.toISOString(),
    featured,
    archive,
  }));
});

router.get("/content/admin/collections", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const result = await query(
    `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
            meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
       FROM content_collections
      ORDER BY created_at DESC, id`,
  );
  res.json(ListContentCollectionsResponse.parse(
    (result.rows as ContentCollectionRow[]).map(toCollection),
  ));
});

router.post("/content/admin/collections", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const parsed = CreateContentCollectionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!validInterval(parsed.data)) {
    res.status(400).json({ error: "startsAt must be before endsAt" });
    return;
  }
  const id = randomUUID();
  const result = await query(
    `INSERT INTO content_collections (id, title, description, starts_at, ends_at, meals, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'draft')
     RETURNING id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
               meals, status, created_at AS "createdAt", approved_at AS "approvedAt"`,
    [
      id,
      parsed.data.title,
      parsed.data.description,
      parsed.data.startsAt,
      parsed.data.endsAt,
      JSON.stringify(parsed.data.meals),
    ],
  );
  res.status(201).json(ListContentCollectionsResponse.element.parse(toCollection(result.rows[0])));
});

router.post("/content/admin/collections/approve-batch", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const parsed = ApproveContentCollectionsBatchBody.safeParse(req.body);
  if (!parsed.success || new Set(parsed.success ? parsed.data.ids : []).size !== 12) {
    res.status(400).json({ error: parsed.success ? "Provide 12 unique collection IDs" : parsed.error.message });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Share the approval lock with single-collection approval so either path
    // observes a consistent approved schedule and meal-ID set.
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [741928603]);
    const draftResult = await client.query(
      `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
              meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
         FROM content_collections WHERE id = ANY($1::text[]) FOR UPDATE`,
      [parsed.data.ids],
    );
    const drafts = draftResult.rows as ContentCollectionRow[];
    if (drafts.length !== 12) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "All twelve monthly drafts must still exist." });
      return;
    }
    if (drafts.some((draft) => draft.status !== "draft")) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Every collection must still be a private draft." });
      return;
    }

    const byMonth = new Map<string, ContentCollectionRow>();
    const mealIds = new Set<string>();
    const windows: Array<{ id: string; month: string; startsAt: Date; endsAt: Date }> = [];
    for (const draft of drafts) {
      const monthParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit",
      }).formatToParts(draft.startsAt);
      const month = `${monthParts.find((part) => part.type === "year")?.value}-${monthParts.find((part) => part.type === "month")?.value}`;
      if (!REVIEWED_2027_DRINKS[month] || byMonth.has(month)) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "The batch must contain exactly one draft for each January–December 2027 month in New York time." });
        return;
      }
      if (!matchesExactNewYorkMonthInterval(month, draft.startsAt, draft.endsAt)) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: `${month}: publication must run from midnight America/New_York on the first day of this month through midnight on the first day of the next month.` });
        return;
      }
      byMonth.set(month, draft);
      const meals = parseMeals(draft.meals) as CollectionInput["meals"];
      const plans = meals.filter((meal) => meal.category === "plan");
      const smoothies = meals.filter((meal) => meal.category === "smoothie");
      const waters = meals.filter((meal) => meal.category === "drink");
      const [reviewedSmoothie, reviewedWater] = REVIEWED_2027_DRINKS[month];
      if (meals.length !== 5 || plans.length !== 3 || smoothies.length !== 1 || waters.length !== 1 ||
          smoothies[0]?.id !== reviewedSmoothie.id ||
          fingerprintReviewedDrink(smoothies[0]) !== reviewedSmoothie.sha256 ||
          waters[0]?.id !== reviewedWater.id ||
          fingerprintReviewedDrink(waters[0]) !== reviewedWater.sha256) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: `${month}: the exact reviewed smoothie and water content fingerprints must match the current private reviewed bundle, alongside three meal plans. Changed or older drink copy, ingredients, instructions, images, or nutrition fail closed.` });
        return;
      }
      if (draft.startsAt.getTime() >= draft.endsAt.getTime() || duplicateMealIds(meals) || invalidEvergreenId(meals)) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: `${month}: schedule or meal IDs are invalid.` });
        return;
      }
      for (const meal of meals) {
        if (mealIds.has(meal.id)) {
          await client.query("ROLLBACK");
          res.status(409).json({ error: "Meal IDs must be unique across all twelve drafts." });
          return;
        }
        mealIds.add(meal.id);
      }
      windows.push({ id: draft.id, month, startsAt: draft.startsAt, endsAt: draft.endsAt });
    }
    if (byMonth.size !== 12) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "The batch must include every month from January through December 2027." });
      return;
    }

    windows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    for (let index = 1; index < windows.length; index += 1) {
      if (windows[index].startsAt.getTime() < windows[index - 1].endsAt.getTime()) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "Monthly collection dates overlap within the batch." });
        return;
      }
    }
    for (const window of windows) {
      const overlap = await client.query(
        `SELECT 1 FROM content_collections
          WHERE status = 'approved' AND starts_at < $2 AND ends_at > $1
          LIMIT 1`,
        [window.startsAt, window.endsAt],
      );
      if (overlap.rowCount) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: `${window.month}: dates overlap an already approved collection.` });
        return;
      }
    }
    const approvedMeals = await client.query(
      `SELECT meal.value->>'id' AS meal_id
         FROM content_collections, jsonb_array_elements(meals) AS meal(value)
        WHERE status = 'approved'`,
    );
    const approvedIds = new Set(approvedMeals.rows.map((row: { meal_id: string }) => row.meal_id));
    if ([...mealIds].some((id) => approvedIds.has(id))) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Meal IDs must be unique across approved collections and this batch." });
      return;
    }

    const approved = await client.query(
      `UPDATE content_collections
          SET status = 'approved', approved_at = CURRENT_TIMESTAMP
        WHERE id = ANY($1::text[]) AND status = 'draft'
        RETURNING id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
                  meals, status, created_at AS "createdAt", approved_at AS "approvedAt"`,
      [parsed.data.ids],
    );
    if (approved.rows.length !== 12) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "The full batch could not be approved; no collections were changed." });
      return;
    }
    const sorted = (approved.rows as ContentCollectionRow[]).sort((a, b) => {
      const monthOf = (row: ContentCollectionRow) => new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit",
      }).format(row.startsAt);
      return monthOf(a).localeCompare(monthOf(b));
    });
    const response = ApproveContentCollectionsBatchResponse.parse({
      collections: sorted.map(toCollection),
    });
    await client.query("COMMIT");
    res.json(response);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});

// Kept behind the owner-authenticated route; accepting a client lets the same
// transaction be exercised against isolated PostgreSQL test tables.
export async function executeApprovedDrinkCorrectionTransaction(
  client: Pick<PoolClient, "query">,
  corrections: ApprovedDrinkCorrection[],
): Promise<{ status: 200 | 409; body: Record<string, unknown> }> {
  const yearStart = newYorkMonthBoundaries("2027-01")?.startsAt;
  const yearEnd = newYorkMonthBoundaries("2027-12")?.endsAt;
  if (!yearStart || !yearEnd) throw new Error("2027 New York month boundaries are unavailable.");
  const conflict = async (message: string) => {
    await client.query("ROLLBACK");
    return { status: 409 as const, body: { error: message } };
  };
  try {
    await client.query("BEGIN");
    // Use the same advisory lock as approval so a concurrently approved 2027
    // schedule cannot be partially observed during this all-month correction.
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [741928603]);
    const clock = await client.query("SELECT clock_timestamp() AS server_now");
    const serverNow = new Date(clock.rows[0].server_now);
    const approvedResult = await client.query(
      `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
              meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
         FROM content_collections
        WHERE status = 'approved' AND starts_at >= $1 AND starts_at < $2
        ORDER BY starts_at
        FOR UPDATE`,
      [yearStart, yearEnd],
    );
    const approved = approvedResult.rows as ContentCollectionRow[];
    if (approved.length !== 12) {
      return conflict("Exactly twelve approved January–December 2027 monthly collections must exist; no changes were made.");
    }
    const correctionById = new Map(corrections.map((correction) => [correction.id, correction]));
    if (correctionById.size !== approved.length ||
        approved.some((collection) => !correctionById.has(collection.id))) {
      return conflict("The request must identify every approved 2027 monthly collection exactly once; no changes were made.");
    }

    const prepared: Array<{ row: ContentCollectionRow; meals: Array<Record<string, unknown>> }> = [];
    const months = new Set<string>();
    for (const collection of approved) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York", year: "numeric", month: "2-digit",
      }).formatToParts(collection.startsAt);
      const month = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
      if (months.has(month) || !REVIEWED_2027_DRINKS[month]) {
        return conflict("There must be exactly one approved collection for each January–December 2027 month; no changes were made.");
      }
      months.add(month);
      const correction = correctionById.get(collection.id);
      if (!correction) {
        return conflict("A monthly correction is missing; no changes were made.");
      }
      const result = prepareApprovedCollectionDrinkCorrection(
        { ...collection, meals: parseMeals(collection.meals) },
        correction,
        draftFingerprint(collection),
        serverNow,
      );
      if ("error" in result) {
        return conflict(`${month}: ${result.error} No changes were made.`);
      }
      prepared.push({ row: collection, meals: result.meals });
    }
    if (months.size !== 12) {
      return conflict("The approved collections must cover every month of 2027; no changes were made.");
    }

    // A correction must not become a live-content edit if row-lock contention
    // held this transaction across the first publication boundary.
    const beforeWrite = await client.query("SELECT clock_timestamp() AS server_now");
    if (prepared.some(({ row }) => row.startsAt.getTime() <= new Date(beforeWrite.rows[0].server_now).getTime())) {
      return conflict("A collection's publication window began during review; no changes were made.");
    }
    const updatedRows: ContentCollectionRow[] = [];
    for (const item of prepared) {
      const updated = await client.query(
        `UPDATE content_collections
            SET meals = $2::jsonb
          WHERE id = $1 AND status = 'approved' AND starts_at > clock_timestamp()
          RETURNING id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
                    meals, status, created_at AS "createdAt", approved_at AS "approvedAt"`,
        [item.row.id, JSON.stringify(item.meals)],
      );
      if (updated.rows.length !== 1) {
        return conflict("A collection changed during correction; no changes were made.");
      }
      updatedRows.push(updated.rows[0] as ContentCollectionRow);
    }
    const response = CorrectApproved2027DrinksResponse.parse({
      collections: updatedRows.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()).map(toCollection),
    });
    const beforeCommit = await client.query("SELECT clock_timestamp() AS server_now");
    if (prepared.some(({ row }) => row.startsAt.getTime() <= new Date(beforeCommit.rows[0].server_now).getTime())) {
      return conflict("A collection's publication window began during correction; no changes were committed.");
    }
    await client.query("COMMIT");
    return { status: 200, body: response };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

router.post("/content/admin/collections/correct-2027-drinks", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const parsed = CorrectApproved2027DrinksBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const shapeError = validateCorrectionBodyShape(req.body);
  if (shapeError) {
    res.status(400).json({ error: shapeError });
    return;
  }
  const corrections = parsed.data.collections.map((item) => ({
    id: item.id,
    expectedFingerprint: item.expectedFingerprint,
    drinks: item.drinks as unknown as [Record<string, unknown>, Record<string, unknown>],
  })) satisfies ApprovedDrinkCorrection[];
  const requestError = validateCorrectionRequest(corrections);
  if (requestError) {
    res.status(400).json({ error: requestError });
    return;
  }
  const client = await pool.connect();
  try {
    const result = await executeApprovedDrinkCorrectionTransaction(client, corrections);
    res.status(result.status).json(result.body);
  } finally {
    client.release();
  }
});

router.put("/content/admin/collections/:id", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const params = UpdateContentCollectionParams.safeParse(req.params);
  const parsed = UpdateContentCollectionBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!validInterval(parsed.data)) {
    res.status(400).json({ error: "startsAt must be before endsAt" });
    return;
  }
  const version = req.header("If-Match");
  if (version && !/^sha256:[0-9a-f]{64}$/.test(version)) {
    res.status(400).json({ error: "Invalid draft version" });
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Importers use a versioned update, so an owner edit between the list refresh
    // and this write cannot silently replace that owner's meal changes.
    if (version) {
      const current = await client.query(
        `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
                meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
           FROM content_collections WHERE id = $1 FOR UPDATE`,
        [params.data.id],
      );
      if (current.rows[0] && draftFingerprint(current.rows[0] as ContentCollectionRow) !== version) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "This draft changed since it was loaded. Refresh before staging drinks." });
        return;
      }
    }
    const result = await client.query(
      `UPDATE content_collections
          SET title = $2, description = $3, starts_at = $4, ends_at = $5, meals = $6::jsonb
        WHERE id = $1 AND status = 'draft'
        RETURNING id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
                  meals, status, created_at AS "createdAt", approved_at AS "approvedAt"`,
      [
        params.data.id,
        parsed.data.title,
        parsed.data.description,
        parsed.data.startsAt,
        parsed.data.endsAt,
        JSON.stringify(parsed.data.meals),
      ],
    );
    if (!result.rows[0]) {
      const existing = await client.query("SELECT status FROM content_collections WHERE id = $1", [params.data.id]);
      await client.query("ROLLBACK");
      res.status(existing.rows[0] ? 409 : 404).json({ error: existing.rows[0] ? "Approved collections cannot be edited" : "Collection not found" });
      return;
    }
    await client.query("COMMIT");
    res.json(UpdateContentCollectionResponse.parse(toCollection(result.rows[0])));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});

router.delete("/content/admin/collections/:id", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const params = DeleteContentCollectionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const deleted = await query(
    "DELETE FROM content_collections WHERE id = $1 AND status = 'draft' RETURNING id",
    [params.data.id],
  );
  if (!deleted.rows[0]) {
    const existing = await query("SELECT status FROM content_collections WHERE id = $1", [params.data.id]);
    if (!existing.rows[0]) {
      res.status(404).json({ error: "Collection not found" });
      return;
    }
    res.status(409).json({ error: "Approved collections cannot be deleted" });
    return;
  }
  res.status(204).end();
});

router.post("/content/admin/collections/:id/approve", async (req, res): Promise<void> => {
  if (rejectAdminRequest(req, res)) return;
  const params = ApproveContentCollectionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize approval checks so concurrent requests cannot approve conflicting
    // schedules or meal IDs based on the same stale set of approved rows.
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [741928603]);
    const draftResult = await client.query(
      `SELECT id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
              meals, status, created_at AS "createdAt", approved_at AS "approvedAt"
         FROM content_collections WHERE id = $1 FOR UPDATE`,
      [params.data.id],
    );
    const draft = draftResult.rows[0] as ContentCollectionRow | undefined;
    if (!draft) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Collection not found" });
      return;
    }
    if (draft.status !== "draft") {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Collection is already approved" });
      return;
    }
    const meals = parseMeals(draft.meals) as CollectionInput["meals"];
    const is2027Month = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric",
    }).format(draft.startsAt) === "2027";
    if (is2027Month) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "2027 monthly drafts must be approved together through the atomic twelve-month batch action." });
      return;
    }
    if (
      draft.startsAt.getTime() >= draft.endsAt.getTime() ||
      duplicateMealIds(meals) ||
      invalidEvergreenId(meals)
    ) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Collection schedule or meal IDs are invalid" });
      return;
    }
    const overlaps = await client.query(
      `SELECT 1 FROM content_collections
        WHERE status = 'approved' AND id <> $1
          AND starts_at < $3 AND ends_at > $2
        LIMIT 1`,
      [draft.id, draft.startsAt, draft.endsAt],
    );
    if (overlaps.rowCount) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Approved collection intervals cannot overlap" });
      return;
    }
    const approvedMeals = await client.query(
      `SELECT meal.value->>'id' AS meal_id
         FROM content_collections, jsonb_array_elements(meals) AS meal(value)
        WHERE status = 'approved' AND id <> $1`,
      [draft.id],
    );
    const alreadyUsed = new Set(approvedMeals.rows.map((row: { meal_id: string }) => row.meal_id));
    if (meals.some(({ id }) => alreadyUsed.has(id))) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Meal IDs must be unique across approved collections" });
      return;
    }
    const approved = await client.query(
      `UPDATE content_collections
          SET status = 'approved', approved_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status = 'draft'
        RETURNING id, title, description, starts_at AS "startsAt", ends_at AS "endsAt",
                  meals, status, created_at AS "createdAt", approved_at AS "approvedAt"`,
      [draft.id],
    );
    await client.query("COMMIT");
    res.json(ApproveContentCollectionResponse.parse(toCollection(approved.rows[0])));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
});

export default router;