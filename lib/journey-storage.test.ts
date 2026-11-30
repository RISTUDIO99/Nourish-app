import assert from 'node:assert/strict';
import test from 'node:test';
import { createJourneyStorage } from './journey-storage';

function fixture() {
  const values = new Map<string, string>();
  let failRead = false;
  let failWrite = false;
  const journal = createJourneyStorage({
    async getItem(key) {
      if (failRead) throw new Error('Disk read failed');
      return values.get(key) ?? null;
    },
    async setItem(key, value) {
      if (failWrite) throw new Error('Disk full');
      values.set(key, value);
    },
  });
  return { journal, values, readFailure: (fail: boolean) => { failRead = fail; },
    writeFailure: (fail: boolean) => { failWrite = fail; } };
}

test('energy and completion survive reopening with the unchanged existing storage key', async () => {
  const f = fixture();
  const key = 'nourish_journey_state:user-a:2026-10-05';
  await f.journal.update(key, 1, { energy: 'steady' });
  await f.journal.update(key, 1, { completed: true });
  assert.deepEqual(await f.journal.read(key), { 1: { energy: 'steady', completed: true } });
});

test('overlapping writes merge rather than overwriting another day or energy selection', async () => {
  const f = fixture();
  await Promise.all([
    f.journal.update('a', 1, { energy: 'low' }),
    f.journal.update('a', 1, { completed: true }),
    f.journal.update('a', 2, { energy: 'bright' }),
  ]);
  assert.deepEqual(await f.journal.read('a'), {
    1: { energy: 'low', completed: true }, 2: { energy: 'bright', completed: false },
  });
});

test('failed writes reject, retain previous entries and allow a real retry', async () => {
  const f = fixture();
  await f.journal.update('a', 1, { energy: 'steady' });
  f.writeFailure(true);
  await assert.rejects(f.journal.update('a', 1, { completed: true }), /Disk full/);
  assert.deepEqual(await f.journal.read('a'), { 1: { energy: 'steady', completed: false } });
  f.writeFailure(false);
  assert.equal((await f.journal.update('a', 1, { completed: true }))[1].completed, true);
});

test('failed reads and corrupt saved data are never silently replaced with an empty journey', async () => {
  const f = fixture();
  f.values.set('a', 'broken JSON');
  await assert.rejects(f.journal.read('a'));
  await assert.rejects(f.journal.update('a', 1, { completed: true }));
  assert.equal(f.values.get('a'), 'broken JSON');
  f.readFailure(true);
  await assert.rejects(f.journal.update('b', 1, { completed: true }), /Disk read failed/);
  assert.equal(f.values.has('b'), false);
});

test('accounts and weeks stay isolated, including writes still running when a screen reopens', async () => {
  const f = fixture();
  const save = f.journal.update('user-a:week-1', 7, { completed: true });
  const reopened = f.journal.read('user-a:week-1');
  await save;
  assert.equal((await reopened)[7].completed, true);
  assert.deepEqual(await f.journal.read('user-b:week-1'), {});
  assert.deepEqual(await f.journal.read('user-a:week-2'), {});
});
