import type { Meal, MealIngredient } from '@/constants/meals';

export type SavedPlan = {
  id: string; name: string; mealId: string; mealTitle: string; image: string;
  savedAt: string; ingredients: MealIngredient[]; snapshot?: Meal;
};
export type PlanDraft = {
  id: string; meal: Meal; savedPlanId: string | null; name: string;
  ingredients: MealIngredient[]; customName: string; customAmount: string;
  customUnit: string; selection: { start: number; end: number } | null;
  amountText: Record<string, string>;
};
export type ScrollAnchor = { itemId: string; offset: number };
export type Workspace = {
  version: 1; ownerId: string; plans: SavedPlan[];
  drafts: Record<string, PlanDraft>; selectedDraftId: string | null;
  anchors: Record<string, ScrollAnchor>;
};
export type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (v: unknown): v is string => typeof v === 'string';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export function isIngredient(v: unknown): v is MealIngredient {
  return object(v) && text(v.id) && text(v.name) && finite(v.amount) &&
    text(v.unit) && finite(v.calories) && finite(v.protein) && finite(v.fiber);
}
export function isMeal(v: unknown): v is Meal {
  return object(v) && text(v.id) && text(v.title) && text(v.description) &&
    text(v.image) && text(v.prepTime) && finite(v.servings) &&
    ['plan', 'smoothie', 'drink'].includes(String(v.category)) &&
    object(v.nutrition) && ['calories', 'protein', 'fiber', 'carbs'].every(k => finite((v.nutrition as Record<string, unknown>)[k])) &&
    Array.isArray(v.ingredients) && v.ingredients.every(isIngredient) &&
    Array.isArray(v.instructions) && v.instructions.every(text);
}
export function isSavedPlan(v: unknown): v is SavedPlan {
  return object(v) && text(v.id) && text(v.name) && text(v.mealId) &&
    text(v.mealTitle) && text(v.image) && text(v.savedAt) &&
    Array.isArray(v.ingredients) && v.ingredients.every(isIngredient) &&
    (v.snapshot === undefined || isMeal(v.snapshot));
}
function isDraft(v: unknown): v is PlanDraft {
  return object(v) && text(v.id) && isMeal(v.meal) &&
    (v.savedPlanId === null || text(v.savedPlanId)) && text(v.name) &&
    Array.isArray(v.ingredients) && v.ingredients.every(isIngredient) &&
    text(v.customName) && text(v.customAmount) && text(v.customUnit) &&
    object(v.amountText) && Object.values(v.amountText).every(text) &&
    (v.selection === null || (object(v.selection) && finite(v.selection.start) &&
      finite(v.selection.end) && v.selection.start >= 0 && v.selection.end >= v.selection.start));
}
export function validateWorkspace(value: unknown, ownerId: string): asserts value is Workspace {
  if (!object(value) || value.version !== 1 || value.ownerId !== ownerId ||
      !Array.isArray(value.plans) || !value.plans.every(isSavedPlan) ||
      new Set(value.plans.map(p => p.id)).size !== value.plans.length ||
      !object(value.drafts) || !Object.entries(value.drafts).every(([id, d]) => isDraft(d) && d.id === id) ||
      !(value.selectedDraftId === null || (text(value.selectedDraftId) && value.selectedDraftId in value.drafts)) ||
      !object(value.anchors) || !Object.values(value.anchors).every(a => object(a) && text(a.itemId) && finite(a.offset))) {
    throw new Error('Workspace could not be validated. Existing data was not replaced.');
  }
}
export function emptyWorkspace(ownerId: string): Workspace {
  return { version: 1, ownerId, plans: [], drafts: {}, selectedDraftId: null, anchors: {} };
}
