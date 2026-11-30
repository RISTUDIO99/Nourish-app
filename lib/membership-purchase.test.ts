import assert from 'node:assert/strict';
import test from 'node:test';
import type { CustomerInfo, MakePurchaseResult, PurchasesPackage, StoreProductChangeInfo } from 'react-native-purchases';
import { STORE_REPLACEMENT_MODE } from '@revenuecat/purchases-typescript-internal';
import { getAndroidProductChange, getPurchaseErrorMessage, isActiveStoreProduct, purchaseMembership } from './membership-purchase';

function info(product?: string, store = 'PLAY_STORE', plan: string | null = 'monthly'): CustomerInfo {
  return {
    activeSubscriptions: product ? [product] : [],
    entitlements: { active: product ? { premium: {
      identifier: 'premium', store, ownershipType: 'PURCHASED',
      productIdentifier: product, productPlanIdentifier: plan,
    } } : {} },
  } as unknown as CustomerInfo;
}
const target = 'nourish_founder_annual:annual';
const item = { product: { identifier: target } } as PurchasesPackage;

test('an existing Play membership is replaced using its exact product and base plan', () => {
  assert.deepEqual(getAndroidProductChange(info('nourish_premium_monthly'), target), {
    oldProductIdentifier: 'nourish_premium_monthly:monthly',
    replacementMode: STORE_REPLACEMENT_MODE.WITHOUT_PRORATION,
  });
  assert.equal(isActiveStoreProduct(info('nourish_premium_monthly'), 'nourish_premium_monthly:monthly'), true);
});

test('new purchases and subscriptions from another store never send Play replacement data', () => {
  assert.equal(getAndroidProductChange(info(), target), null);
  assert.equal(getAndroidProductChange(info('premium_monthly', 'APP_STORE'), target), null);
});

test('same-plan purchases are blocked and multiple Play memberships are not guessed', () => {
  assert.throws(() => getAndroidProductChange(info('premium_monthly:monthly'), 'premium_monthly:monthly'), /already active/);
  const multiple = info('premium_monthly:monthly');
  const other = info('founder_annual:annual').entitlements.active.premium;
  const both = { ...multiple, activeSubscriptions: ['premium_monthly:monthly', 'founder_annual:annual'],
    entitlements: { active: { ...multiple.entitlements.active, founder: { ...other, identifier: 'founder' } } } } as unknown as CustomerInfo;
  assert.throws(() => getAndroidProductChange(both, target), /More than one/);
});

test('the Android upgrade passes replacement data to the actual billing adapter; iOS does not', async () => {
  const calls: Array<StoreProductChangeInfo | null> = [];
  let freshReads = 0;
  const store = {
    async getFreshInfo() { freshReads++; return info('nourish_premium_monthly'); },
    async buy(_item: PurchasesPackage, change: StoreProductChangeInfo | null) {
      calls.push(change);
      return { customerInfo: info(target) } as MakePurchaseResult;
    },
  };
  await purchaseMembership(store, item, true, () => true);
  await purchaseMembership(store, item, false, () => true);
  assert.equal(freshReads, 1);
  assert.equal(calls[0]?.oldProductIdentifier, 'nourish_premium_monthly:monthly');
  assert.equal(calls[1], null);
});

test('identity changes and unavailable customer info fail closed before opening billing', async () => {
  let purchases = 0;
  const store = {
    async getFreshInfo() { return info(); },
    async buy() { purchases++; return {} as MakePurchaseResult; },
  };
  await assert.rejects(purchaseMembership(store, item, true, () => false), /account changed/);
  await assert.rejects(purchaseMembership({
    ...store, getFreshInfo: async () => { throw new Error('Store offline'); },
  }, item, true, () => true), /Store offline/);
  assert.equal(purchases, 0);
});

test('an account switch during billing cannot report success for the new account', async () => {
  let current = true;
  await assert.rejects(purchaseMembership({
    async getFreshInfo() { return info(); },
    async buy() { current = false; return {} as MakePurchaseResult; },
  }, item, true, () => current), /do not purchase again/);
});

test('cancellation is quiet, while store diagnostic codes and errors remain visible', () => {
  assert.equal(getPurchaseErrorMessage({ userCancelled: true, message: 'cancelled' }), null);
  assert.equal(getPurchaseErrorMessage({ code: 5, message: 'Product unavailable' }), 'Product unavailable (Store code 5)');
});
