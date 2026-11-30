import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  prepareApprovedCollectionDrinkCorrection,
  validateCorrectionBodyShape,
  validateCorrectionRequest,
  type ApprovedDrinkCorrection,
} from "./correct-2027-drinks.js";
import { fingerprintReviewedDrink } from "./reviewed-2027-drinks.js";
import { newYorkMonthBoundaries } from "./new-york-month-boundaries.js";

const bundlePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../release-artifacts/drinks-2027/drinks-bundle.json",
);
const bundle = JSON.parse(readFileSync(bundlePath, "utf8")) as {
  months: Array<{ month: string; drinks: Array<Record<string, unknown>> }>;
};
const january = bundle.months[0];
const bounds = newYorkMonthBoundaries("2027-01");
if (!bounds) throw new Error("January 2027 bounds are missing.");
const januaryStartsAt = bounds.startsAt;
const januaryEndsAt = bounds.endsAt;

function fixture() {
  const plans: Array<Record<string, unknown>> = [
    { id: "plan-one", category: "plan", arbitrary: { preserved: true } },
    { id: "plan-two", category: "plan" },
    { id: "plan-three", category: "plan" },
  ];
  const meals: Array<Record<string, unknown>> = [
    plans[0],
    { ...january.drinks[0], title: "Old smoothie copy" },
    plans[1],
    { ...january.drinks[1], description: "Old water copy" },
    plans[2],
  ];
  const correction: ApprovedDrinkCorrection = {
    id: "collection-2027-01",
    expectedFingerprint: "sha256:" + "a".repeat(64),
    drinks: january.drinks as [Record<string, unknown>, Record<string, unknown>],
  };
  return {
    plans,
    correction,
    collection: {
      id: correction.id,
      startsAt: januaryStartsAt,
      endsAt: januaryEndsAt,
      meals,
      status: "approved",
    },
  };
}

test("request validation requires twelve unique IDs and SHA-256 versions", () => {
  const { correction } = fixture();
  const all = Array.from({ length: 12 }, (_, index) => ({
    ...correction,
    id: `collection-${index}`,
  }));
  assert.equal(validateCorrectionRequest(all), null);
  assert.match(validateCorrectionRequest(all.slice(0, 11)) ?? "", /exactly twelve/);
  all[11] = { ...all[11], id: all[0].id };
  assert.match(validateCorrectionRequest(all) ?? "", /unique/);
  all[11] = { ...all[11], id: "last", expectedFingerprint: "stale" };
  assert.match(validateCorrectionRequest(all) ?? "", /SHA-256/);
});

test("request shape rejects extra fields at every correction and drink level", () => {
  const { correction } = fixture();
  const body = {
    confirmationPhrase: "CORRECT 2027 DRINKS",
    collections: [{
      id: correction.id,
      expectedFingerprint: correction.expectedFingerprint,
      drinks: correction.drinks,
    }],
  };
  assert.equal(validateCorrectionBodyShape(body), null);
  assert.match(
    validateCorrectionBodyShape({ ...body, force: true }) ?? "",
    /unexpected or missing fields/,
  );
  const extraDrink = { ...correction.drinks[0], unreviewed: true };
  const changed = {
    ...body,
    collections: [{ ...body.collections[0], drinks: [extraDrink, correction.drinks[1]] }],
  };
  assert.match(validateCorrectionBodyShape(changed) ?? "", /exactly the reviewed meal fields/);
});

test("correction replaces only approved drinks and preserves meal-plan values and order", () => {
  const { plans, correction, collection } = fixture();
  const result = prepareApprovedCollectionDrinkCorrection(
    collection,
    correction,
    correction.expectedFingerprint,
    new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("meals" in result);
  assert.equal(result.changed, true);
  assert.deepEqual(
    result.meals.map((meal) => meal.category),
    ["plan", "smoothie", "plan", "drink", "plan"],
  );
  for (const plan of plans) {
    const preserved: Record<string, unknown> | undefined =
      result.meals.find((meal) => meal.id === plan.id);
    assert.deepEqual(preserved, plan);
  }
  assert.equal(result.meals[1], correction.drinks[0]);
  assert.equal(result.meals[3], correction.drinks[1]);
});

test("a correction cannot silently alter drink nutrition, photos or ingredient quantities", () => {
  const { correction, collection } = fixture();
  const changedPhoto = structuredClone(collection);
  changedPhoto.meals[1].image = "https://example.com/different.jpg";
  const photoResult = prepareApprovedCollectionDrinkCorrection(
    changedPhoto, correction, correction.expectedFingerprint, new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in photoResult && /non-claim/.test(photoResult.error));

  const changedNutrition = structuredClone(collection);
  (changedNutrition.meals[3].nutrition as { calories: number }).calories = 999;
  const nutritionResult = prepareApprovedCollectionDrinkCorrection(
    changedNutrition, correction, correction.expectedFingerprint, new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in nutritionResult && /non-claim/.test(nutritionResult.error));

  const changedQuantity = structuredClone(collection);
  ((changedQuantity.meals[1].ingredients as Array<{ amount: number }>)[0]).amount = 999;
  const quantityResult = prepareApprovedCollectionDrinkCorrection(
    changedQuantity, correction, correction.expectedFingerprint, new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in quantityResult && /non-claim/.test(quantityResult.error));
});

test("stale, started, and already-corrected collections fail closed", () => {
  const { correction, collection } = fixture();
  const stale = prepareApprovedCollectionDrinkCorrection(
    collection, correction, "sha256:" + "b".repeat(64), new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in stale && /changed since it was reviewed/.test(stale.error));
  const started = prepareApprovedCollectionDrinkCorrection(
    collection, correction, correction.expectedFingerprint, januaryStartsAt,
  );
  assert.ok("error" in started && /future/.test(started.error));

  const current = structuredClone(collection);
  current.meals = [
    current.meals[0],
    correction.drinks[0],
    current.meals[2],
    correction.drinks[1],
    current.meals[4],
  ];
  const alreadyCorrect = prepareApprovedCollectionDrinkCorrection(
    current, correction, correction.expectedFingerprint, new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in alreadyCorrect && /already current/.test(alreadyCorrect.error));

  const altered = structuredClone(correction.drinks[0]);
  altered.description = "changed reviewed content";
  assert.notEqual(fingerprintReviewedDrink(altered), fingerprintReviewedDrink(correction.drinks[0]));
  const invalidCandidate = {
    ...correction,
    drinks: [altered, correction.drinks[1]] as [Record<string, unknown>, Record<string, unknown>],
  };
  const invalid = prepareApprovedCollectionDrinkCorrection(
    collection, invalidCandidate, correction.expectedFingerprint, new Date("2026-12-31T12:00:00.000Z"),
  );
  assert.ok("error" in invalid && /reviewed fingerprints/.test(invalid.error));
});