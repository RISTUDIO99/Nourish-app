import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceStore } from './workspace-store';
import { emptyWorkspace, type Storage } from './workspace-types';
import { inspectLegacy, LEGACY_SAVED_KEY, preserveLegacySavedPlans } from './preservation';
import { intersects, minimumPaneWidth, workspaceRegions } from './geometry';

function fixture(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  const storage: Storage = {
    async getItem(key) { return values.get(key) ?? null; },
    async setItem(key, value) { writes.push(key); values.set(key, value); },
  };
  return { values, writes, storage };
}
const meal = {
  id: 'recipe-a', category: 'plan' as const, title: 'Synthetic recipe', description: 'Fixture',
  image: '', prepTime: '10 min', servings: 1, nutrition: { calories: 1, protein: 1, fiber: 1, carbs: 1 },
  ingredients: [{ id: 'ingredient-a', name: 'Fixture', amount: 1, unit: 'cup', calories: 1, protein: 1, fiber: 1 }],
  instructions: ['Fixture step'],
};
const plan = {
  id: 'plan-a', name: 'Fixture plan', mealId: meal.id, mealTitle: meal.title,
  image: '', savedAt: '2026-11-04T00:00:00Z', ingredients: meal.ingredients, snapshot: meal,
};

test('legacy preservation keeps original bytes, unknown records, IDs and content without assigning ownership; rerun is idempotent', async () => {
  const original = JSON.stringify([plan, { id: 'future-a', version: 99, futureField: ['retain'] }], null, 2);
  const f = fixture({ [LEGACY_SAVED_KEY]: original });
  const first = await preserveLegacySavedPlans(f.storage);
  assert.equal(first?.ownerId, null);
  assert.equal(first?.originalBytes, original);
  assert.deepEqual(first?.records.map(r => r.id), ['plan-a', 'future-a']);
  assert.equal(first?.records[1].kind, 'unrecognized');
  assert.deepEqual(first?.records[1].value, { id: 'future-a', version: 99, futureField: ['retain'] });
  assert.equal(f.values.get(LEGACY_SAVED_KEY), original);
  const count = f.writes.length;
  assert.deepEqual(await preserveLegacySavedPlans(f.storage), first);
  assert.equal(f.writes.length, count);
});

test('missing/duplicate record identities or corrupt source fail before writing anything', async () => {
  for (const raw of ['broken-json', '{}', '[{"name":"no-id"}]', '[{"id":"same"},{"id":"same"}]']) {
    const f = fixture({ [LEGACY_SAVED_KEY]: raw });
    await assert.rejects(preserveLegacySavedPlans(f.storage));
    assert.equal(f.values.get(LEGACY_SAVED_KEY), raw);
    assert.equal(f.writes.length, 0);
  }
});

test('destination verification failure retains original and previous active pointer', async () => {
  const raw = JSON.stringify([plan]);
  const f = fixture({ [LEGACY_SAVED_KEY]: raw, '@nourish/duo-preserved-saved-v2:active': 'old-active' });
  const bad: Storage = { ...f.storage, async setItem(key, value) {
    await f.storage.setItem(key, key.endsWith(':snapshot') ? '{"truncated":true}' : value);
  } };
  await assert.rejects(preserveLegacySavedPlans(bad), /differs/);
  assert.equal(f.values.get(LEGACY_SAVED_KEY), raw);
  assert.equal(f.values.get('@nourish/duo-preserved-saved-v2:active'), 'old-active');
});

test('storage failure and changed source never switch the migration pointer', async () => {
  const raw = JSON.stringify([plan]);
  const f = fixture({ [LEGACY_SAVED_KEY]: raw });
  await assert.rejects(preserveLegacySavedPlans({
    ...f.storage, async setItem() { throw new Error('Synthetic storage failure'); },
  }));
  assert.equal(f.values.get('@nourish/duo-preserved-saved-v2:active'), undefined);
  await assert.rejects(preserveLegacySavedPlans({
    ...f.storage, async setItem(key, value) {
      await f.storage.setItem(key, value);
      f.values.set(LEGACY_SAVED_KEY, JSON.stringify([{ ...plan, name: 'Changed elsewhere' }]));
    },
  }), /Original changed/);
  assert.equal(f.values.get('@nourish/duo-preserved-saved-v2:active'), undefined);
});

test('account-scoped drafts, selection, records and item-ID anchors survive new sessions without crossing accounts', async () => {
  const f = fixture();
  const a = createWorkspaceStore(f.storage, 'account-a', 'session-one');
  const state = emptyWorkspace('account-a');
  state.plans = [plan];
  state.drafts['meal:recipe-a'] = { id: 'meal:recipe-a', meal, savedPlanId: null,
    name: 'Half typed', ingredients: meal.ingredients, customName: 'Partial', customAmount: '2',
    customUnit: 'cup', selection: { start: 2, end: 5 }, amountText: { 'ingredient-a': '1.' } };
  state.selectedDraftId = 'meal:recipe-a';
  state.anchors.library = { itemId: 'recipe-a', offset: 14 };
  await a.write(state);
  a.close();
  const b = createWorkspaceStore(f.storage, 'account-b', 'session-two');
  assert.deepEqual(await b.read(), emptyWorkspace('account-b'));
  const reopened = createWorkspaceStore(f.storage, 'account-a', 'session-three');
  assert.deepEqual(await reopened.read(), state);
});

test('a session ending during a write cannot switch its active pointer or contaminate another account', async () => {
  const f = fixture();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { started = resolve; });
  const paused: Storage = { ...f.storage, async setItem(key, value) {
    started(); await gate; await f.storage.setItem(key, value);
  } };
  const a = createWorkspaceStore(paused, 'account-a', 'session-one');
  const write = a.write(emptyWorkspace('account-a'));
  await entered;
  a.close();
  release();
  await assert.rejects(write, /session ended/);
  assert.equal(f.values.get('@nourish/duo-workspace-v1:account-a:active'), undefined);
  assert.deepEqual(await createWorkspaceStore(f.storage, 'account-b', 'session-two').read(), emptyWorkspace('account-b'));
});

test('unreadable revisions and account mismatch are not replaced with empty writable data', async () => {
  const f = fixture({
    '@nourish/duo-workspace-v1:account-a:active': '@nourish/duo-workspace-v1:account-a:revision:old',
    '@nourish/duo-workspace-v1:account-a:revision:old': 'broken-original',
  });
  const store = createWorkspaceStore(f.storage, 'account-a', 'session-one');
  await assert.rejects(store.read());
  assert.equal(f.writes.length, 0);
  assert.throws(() => store.write(emptyWorkspace('account-b')), /validated/);
  assert.equal(f.values.get('@nourish/duo-workspace-v1:account-a:revision:old'), 'broken-original');
});

test('new revision write failure leaves the prior validated active revision intact', async () => {
  const f = fixture();
  const first = createWorkspaceStore(f.storage, 'account-a', 'session-one');
  const state = emptyWorkspace('account-a');
  state.plans = [plan];
  await first.write(state);
  first.close();
  const originalPointer = f.values.get('@nourish/duo-workspace-v1:account-a:active');
  const fail: Storage = { ...f.storage, async setItem() { throw new Error('Synthetic disk full'); } };
  await assert.rejects(createWorkspaceStore(fail, 'account-a', 'session-two').write(emptyWorkspace('account-a')));
  assert.equal(f.values.get('@nourish/duo-workspace-v1:account-a:active'), originalPointer);
  assert.deepEqual(await createWorkspaceStore(f.storage, 'account-a', 'session-three').read(), state);
});

test('live allocated bounds choose composition without changing domain state', () => {
  const before = JSON.stringify(inspectLegacy(JSON.stringify([plan])));
  const bounds = { x: 0, y: 0, width: 1000, height: 800 };
  const expanded = workspaceRegions(bounds);
  assert.equal(expanded.expanded, true);
  assert.ok(expanded.list && expanded.detail);
  assert.equal(intersects(expanded.list, expanded.detail), false);
  const compact = workspaceRegions({ ...bounds, width: 390 });
  assert.equal(compact.expanded, false);
  const blocked = workspaceRegions({ ...bounds, width: 0 });
  assert.equal(blocked.list, null);
  assert.equal(JSON.stringify(inspectLegacy(JSON.stringify([plan]))), before);
});

test('compact and expanded compositions follow available width across phone and multitasking sizes', () => {
  const contentMinimum = 361;
  for (const width of [320, 360, 375, 390, 402]) {
    const bounds = { x: 0, y: 0, width, height: 874 };
    const regions = workspaceRegions(bounds, contentMinimum);
    assert.equal(regions.expanded, false, `${width}pt should use one compact composition`);
    assert.deepEqual(regions.list, bounds);
    assert.deepEqual(regions.detail, bounds);
  }
  for (const width of [768, 896, 1024]) {
    const regions = workspaceRegions({ x: 0, y: 0, width, height: 874 }, contentMinimum);
    assert.equal(regions.expanded, true, `${width}pt should have enough width for both panes`);
    assert.ok(regions.list && regions.detail);
    assert.ok(regions.list.x + regions.list.width <= regions.detail.x);
    assert.ok(regions.detail.x + regions.detail.width <= width);
  }
});

test('composition responds to content fit, not orientation or height', () => {
  const min = 361;
  for (const height of [300, 874, 1600]) {
    assert.equal(workspaceRegions({ x: 0, y: 0, width: 745, height }, min).expanded, false);
    const regions = workspaceRegions({ x: 0, y: 0, width: 746, height }, min);
    assert.equal(regions.expanded, true);
    assert.equal(regions.list?.width, min);
    assert.equal(regions.detail?.width, min);
  }
});

test('translated bounds and all feasible widths keep both panes inside the view', () => {
  for (let width = 1; width <= 2200; width += 7) {
    const bounds = { x: 17, y: 29, width, height: 620 };
    const regions = workspaceRegions(bounds, 361);
    for (const pane of [regions.list, regions.detail]) {
      assert.ok(pane);
      assert.ok(pane.x >= bounds.x && pane.y === bounds.y);
      assert.ok(pane.x + pane.width <= bounds.x + width + 0.001);
      assert.equal(pane.height, bounds.height);
      if (regions.expanded) assert.ok(pane.width >= 361);
    }
  }
});

test('invalid bounds never manufacture an expanded canvas', () => {
  for (const width of [0, -1, NaN, Infinity]) {
    const regions = workspaceRegions({ x: 0, y: 0, width, height: 874 });
    assert.equal(regions.list, null);
    assert.equal(regions.detail, null);
    assert.equal(regions.expanded, false);
  }
});

test('live text scale raises content minimum rather than selecting a device class', () => {
  assert.equal(minimumPaneWidth(1), 361);
  assert.equal(minimumPaneWidth(2), 560);
  const bounds = { x: 0, y: 0, width: 1024, height: 800 };
  assert.equal(workspaceRegions(bounds, minimumPaneWidth(1)).expanded, true);
  assert.equal(workspaceRegions(bounds, minimumPaneWidth(2)).expanded, false);
});
