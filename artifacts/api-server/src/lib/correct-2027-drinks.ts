import {
  fingerprintReviewedDrink,
  REVIEWED_2027_DRINKS,
} from "./reviewed-2027-drinks.js";
import { matchesExactNewYorkMonthInterval } from "./new-york-month-boundaries.js";

export type ApprovedDrinkCorrection = {
  id: string;
  expectedFingerprint: string;
  drinks: [Record<string, unknown>, Record<string, unknown>];
};

export type ApprovedCollectionForDrinkCorrection = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  meals: unknown;
  status: string;
};

function hasExactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => actual.includes(key));
}

export function validateCorrectionBodyShape(value: unknown): string | null {
  if (!hasExactKeys(value, ["confirmationPhrase", "collections"]) ||
      !Array.isArray(value.collections)) {
    return "The correction request contains unexpected or missing fields.";
  }
  for (const item of value.collections) {
    if (!hasExactKeys(item, ["id", "expectedFingerprint", "drinks"]) ||
        !Array.isArray(item.drinks)) {
      return "Each monthly correction must contain only id, expectedFingerprint, and drinks.";
    }
    for (const drink of item.drinks) {
      if (!hasExactKeys(drink, [
        "id", "category", "title", "description", "image", "prepTime",
        "servings", "nutrition", "ingredients", "instructions",
      ]) || !hasExactKeys(drink.nutrition, ["calories", "protein", "fiber", "carbs"]) ||
          !Array.isArray(drink.ingredients) ||
          drink.ingredients.some((ingredient) => !hasExactKeys(ingredient, [
            "id", "name", "amount", "unit", "calories", "protein", "fiber",
          ]))) {
        return "Drink objects must contain exactly the reviewed meal fields.";
      }
    }
  }
  return null;
}

export function validateCorrectionRequest(
  corrections: ApprovedDrinkCorrection[],
): string | null {
  if (corrections.length !== 12) return "Provide exactly twelve monthly corrections.";
  if (new Set(corrections.map(({ id }) => id)).size !== 12) {
    return "Collection IDs must be unique.";
  }
  if (corrections.some(({ expectedFingerprint }) => !/^sha256:[0-9a-f]{64}$/.test(expectedFingerprint))) {
    return "Every expectedFingerprint must be a SHA-256 collection fingerprint.";
  }
  return null;
}

function monthOf(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
}

function preservedDrinkFieldsMatch(
  original: Record<string, unknown>,
  corrected: Record<string, unknown>,
): boolean {
  function withoutClaimCopy(drink: Record<string, unknown>): Record<string, unknown> | null {
    if (!Array.isArray(drink.ingredients) ||
        drink.ingredients.some((item) => !item || typeof item !== "object" || Array.isArray(item))) {
      return null;
    }
    const { title: _title, description: _description, instructions: _instructions, ingredients, ...rest } = drink;
    return {
      ...rest,
      ingredients: (ingredients as Array<Record<string, unknown>>).map(({ name: _name, ...fields }) => fields),
    };
  }
  const originalPreserved = withoutClaimCopy(original);
  const correctedPreserved = withoutClaimCopy(corrected);
  return originalPreserved !== null && correctedPreserved !== null &&
    fingerprintReviewedDrink(originalPreserved) === fingerprintReviewedDrink(correctedPreserved);
}

export function prepareApprovedCollectionDrinkCorrection(
  collection: ApprovedCollectionForDrinkCorrection,
  correction: ApprovedDrinkCorrection,
  currentFingerprint: string,
  serverNow: Date,
): { meals: Array<Record<string, unknown>>; changed: boolean } | { error: string } {
  if (collection.id !== correction.id) return { error: "Correction ID does not match the approved collection." };
  if (collection.status !== "approved") return { error: "Only approved collections can be corrected." };
  if (collection.startsAt.getTime() <= serverNow.getTime()) {
    return { error: "Only scheduled future collections can be corrected." };
  }
  const month = monthOf(collection.startsAt);
  const reviewed = REVIEWED_2027_DRINKS[month];
  if (!reviewed || !matchesExactNewYorkMonthInterval(month, collection.startsAt, collection.endsAt)) {
    return { error: "The collection is not an exact January–December 2027 New York month." };
  }
  if (correction.expectedFingerprint !== currentFingerprint) {
    return { error: `${month}: the collection changed since it was reviewed.` };
  }
  const meals = (typeof collection.meals === "string"
    ? JSON.parse(collection.meals)
    : collection.meals) as Array<Record<string, unknown>>;
  if (!Array.isArray(meals) || meals.length !== 5 ||
      meals.some((meal) => !meal || typeof meal !== "object" || Array.isArray(meal))) {
    return { error: `${month}: expected exactly three plans, one smoothie, and one water.` };
  }
  const plans = meals.filter((meal) => meal.category === "plan");
  const smoothies = meals.filter((meal) => meal.category === "smoothie");
  const waters = meals.filter((meal) => meal.category === "drink");
  if (plans.length !== 3 || smoothies.length !== 1 || waters.length !== 1 ||
      new Set(meals.map((meal) => meal.id)).size !== 5 ||
      smoothies[0]?.id !== reviewed[0].id || waters[0]?.id !== reviewed[1].id) {
    return { error: `${month}: the original plan/drink counts or reviewed drink IDs do not match.` };
  }
  const [smoothie, water] = correction.drinks;
  if (smoothie.category !== "smoothie" || water.category !== "drink" ||
      smoothie.id !== reviewed[0].id || water.id !== reviewed[1].id ||
      fingerprintReviewedDrink(smoothie) !== reviewed[0].sha256 ||
      fingerprintReviewedDrink(water) !== reviewed[1].sha256) {
    return { error: `${month}: corrected drink objects do not match the reviewed fingerprints.` };
  }
  if (!preservedDrinkFieldsMatch(smoothies[0], smoothie) ||
      !preservedDrinkFieldsMatch(waters[0], water)) {
    return { error: `${month}: photos, nutrition, ingredient quantities, and other non-claim drink data must remain unchanged.` };
  }
  const changed =
    fingerprintReviewedDrink(smoothies[0]) !== reviewed[0].sha256 ||
    fingerprintReviewedDrink(waters[0]) !== reviewed[1].sha256;
  if (!changed) return { error: `${month}: the reviewed drinks are already current; no changes were made.` };

  return {
    meals: meals.map((meal) => {
      if (meal.category === "smoothie") return smoothie;
      if (meal.category === "drink") return water;
      return meal;
    }),
    changed,
  };
}