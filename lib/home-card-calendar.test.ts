import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveHomeCardDate, selectHomeCard } from './home-card-calendar';

const assets = [
  'home-card-default-2026.webp',
  'home-card-thanksgiving-2026.webp',
];

function card(date: string, filenames: readonly string[] = assets) {
  return selectHomeCard(new Date(`${date}T12:00:00`), filenames);
}

test('2026 holiday card windows take precedence over monthly/default art', () => {
  assert.deepEqual(card('2026-11-05'), {
    kind: 'thanksgiving',
    filename: 'home-card-thanksgiving-2026.webp',
  });
  assert.equal(card('2026-12-01', [
    ...assets,
    'home-card-christmas-2026.webp',
  ])?.filename, 'home-card-christmas-2026.webp');
  assert.equal(card('2026-12-28', [
    ...assets,
    'home-card-new-year-2026.webp',
  ])?.filename, 'home-card-new-year-2026.webp');
  assert.equal(card('2027-01-02', [
    ...assets,
    'home-card-new-year-2027.webp',
  ])?.filename, 'home-card-new-year-2027.webp');
  assert.equal(card('2026-07-05', [
    ...assets,
    'home-card-fourth-of-july-2026.webp',
  ])?.filename, 'home-card-fourth-of-july-2026.webp');
});

test('holiday boundaries and other dates use monthly art or the standing default', () => {
  const withMonthly = [...assets, 'home-card-monthly-10-2026.webp'];
  assert.equal(card('2026-10-15', withMonthly)?.filename, 'home-card-monthly-10-2026.webp');
  assert.equal(card('2026-12-27')?.filename, 'home-card-default-2026.webp');
  assert.equal(card('2026-12-27', [
    ...assets,
    'home-card-christmas-2026.webp',
    'home-card-new-year-2026.webp',
  ])?.filename, 'home-card-default-2026.webp');
  assert.equal(card('2026-11-30')?.kind, 'thanksgiving');
  assert.equal(card('2026-12-26')?.kind, 'christmas');
  assert.equal(card('2026-12-27')?.kind, 'monthly');
  assert.equal(card('2027-01-03')?.kind, 'monthly');
  assert.equal(card('2026-07-06')?.kind, 'monthly');
});

test('current-year art wins and older default art is a safe fallback', () => {
  assert.equal(card('2027-10-15', [
    'home-card-default-2026.webp',
    'home-card-default-2027.webp',
    'home-card-monthly-10-2027.webp',
  ])?.filename, 'home-card-monthly-10-2027.webp');
  assert.equal(card('2027-10-15', [
    'home-card-default-2026.webp',
  ])?.filename, 'home-card-default-2026.webp');
});

test('date override is development-only and validates calendar dates', () => {
  const now = new Date(2026, 10, 5, 12);
  assert.equal(resolveHomeCardDate('2026-10-15', false, now), now);
  const overridden = resolveHomeCardDate('2026-10-15', true, now);
  assert.deepEqual(
    [overridden.getFullYear(), overridden.getMonth() + 1, overridden.getDate()],
    [2026, 10, 15],
  );
  assert.equal(resolveHomeCardDate('2026-02-30', true, now), now);
});
