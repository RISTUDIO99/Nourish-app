import assert from 'node:assert/strict';
import test from 'node:test';
import { canAccessMeal, canCustomizeMeal, isRotatingCollectionMeal } from './access';

const monthlyMeal = 'november-turkey-plate';
const evergreenMeal = 'golden-salmon-bowl';
const founderMeal = 'white-bean-herb-stew';
const free = { isPremium: false, isFounderDiamond: false, isTrial: false };
const premium = { isPremium: true, isFounderDiamond: false, isTrial: false };
const trial = { isPremium: false, isFounderDiamond: false, isTrial: true };
const founder = { isPremium: true, isFounderDiamond: true, isTrial: false };

test('monthly collection meals are viewable by Premium and trial, but only Founder can edit or save', () => {
  assert.equal(isRotatingCollectionMeal(monthlyMeal), true);
  assert.equal(canAccessMeal(monthlyMeal, free), false);
  assert.equal(canCustomizeMeal(monthlyMeal, free), false);
  for (const access of [premium, trial]) {
    assert.equal(canAccessMeal(monthlyMeal, access), true);
    assert.equal(canCustomizeMeal(monthlyMeal, access), false);
  }
  assert.equal(canAccessMeal(monthlyMeal, founder), true);
  assert.equal(canCustomizeMeal(monthlyMeal, founder), true);
});

test('existing evergreen access and customization remain unchanged', () => {
  assert.equal(isRotatingCollectionMeal(evergreenMeal), false);
  assert.equal(canAccessMeal(evergreenMeal, free), true);
  assert.equal(canCustomizeMeal(evergreenMeal, free), false);
  assert.equal(canCustomizeMeal(evergreenMeal, premium), true);
  assert.equal(canCustomizeMeal(evergreenMeal, trial), true);
  assert.equal(canCustomizeMeal(founderMeal, premium), false);
  assert.equal(canCustomizeMeal(founderMeal, founder), true);
});