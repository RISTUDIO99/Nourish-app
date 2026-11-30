import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  fingerprintReviewedDrink,
  REVIEWED_2027_DRINKS,
} from "./reviewed-2027-drinks.js";
import {
  matchesExactNewYorkMonthInterval,
  newYorkMonthBoundaries,
} from "./new-york-month-boundaries.js";

const bundlePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../release-artifacts/drinks-2027/drinks-bundle.json",
);
const bundle = JSON.parse(readFileSync(bundlePath, "utf8")) as {
  months: Array<{ month: string; drinks: Array<Record<string, unknown>> }>;
};

test("all reviewed 2027 drink fingerprints match the private source bundle", () => {
  assert.equal(bundle.months.length, 12);
  assert.equal(Object.keys(REVIEWED_2027_DRINKS).length, 12);
  for (const month of bundle.months) {
    const expected = REVIEWED_2027_DRINKS[month.month];
    assert.ok(expected, `Missing fingerprint set for ${month.month}`);
    assert.equal(month.drinks.length, 2);
    for (let index = 0; index < month.drinks.length; index += 1) {
      const drink = month.drinks[index];
      assert.equal(drink.id, expected[index].id);
      assert.equal(fingerprintReviewedDrink(drink), expected[index].sha256);
    }
  }
});

test("copy, ingredient, and instruction edits invalidate a reviewed fingerprint", () => {
  for (const month of bundle.months) {
    const expected = REVIEWED_2027_DRINKS[month.month];
    for (let index = 0; index < month.drinks.length; index += 1) {
      const original = month.drinks[index];
      const originalFingerprint = expected[index].sha256;
      const variants: Array<Record<string, unknown>> = [];

      variants.push({ ...original, title: `${String(original.title)} changed` });
      variants.push({ ...original, description: `${String(original.description)} changed` });
      const changedIngredient = structuredClone(original);
      const ingredients = changedIngredient.ingredients as Array<Record<string, unknown>>;
      ingredients[0] = { ...ingredients[0], name: `${String(ingredients[0].name)} changed` };
      variants.push(changedIngredient);
      const changedInstruction = structuredClone(original);
      const instructions = changedInstruction.instructions as string[];
      instructions[0] = `${instructions[0]} changed`;
      variants.push(changedInstruction);

      for (const changed of variants) {
        assert.notEqual(
          fingerprintReviewedDrink(changed),
          originalFingerprint,
          `${month.month} ${String(original.id)} content change passed fingerprint check`,
        );
      }
    }
  }
});

test("New York monthly boundaries cover the exact calendar month, including DST", () => {
  const expectedUtc = new Map([
    ["2027-01", ["2027-01-01T05:00:00.000Z", "2027-02-01T05:00:00.000Z"]],
    ["2027-03", ["2027-03-01T05:00:00.000Z", "2027-04-01T04:00:00.000Z"]],
    ["2027-07", ["2027-07-01T04:00:00.000Z", "2027-08-01T04:00:00.000Z"]],
    ["2027-11", ["2027-11-01T04:00:00.000Z", "2027-12-01T05:00:00.000Z"]],
  ]);
  for (let index = 1; index <= 12; index += 1) {
    const month = `2027-${String(index).padStart(2, "0")}`;
    const boundaries = newYorkMonthBoundaries(month);
    assert.ok(boundaries, `Missing expected bounds for ${month}`);
    assert.ok(matchesExactNewYorkMonthInterval(month, boundaries.startsAt, boundaries.endsAt));
    if (expectedUtc.has(month)) {
      assert.deepEqual(
        [boundaries.startsAt.toISOString(), boundaries.endsAt.toISOString()],
        expectedUtc.get(month),
      );
    }
  }
  assert.equal(newYorkMonthBoundaries("2026-12"), null);
  assert.equal(
    matchesExactNewYorkMonthInterval(
      "2027-01",
      new Date("2027-01-01T05:00:00.000Z"),
      new Date("2027-01-02T05:00:00.000Z"),
    ),
    false,
    "A one-day window must not qualify as January",
  );
  assert.equal(
    matchesExactNewYorkMonthInterval(
      "2027-01",
      new Date("2027-01-01T05:00:00.000Z"),
      new Date("2027-03-01T05:00:00.000Z"),
    ),
    false,
    "A gapped multi-month window must not qualify as January",
  );
});