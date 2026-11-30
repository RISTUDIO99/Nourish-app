import { isSavedPlan, type Storage, type SavedPlan } from './workspace-types';

export const LEGACY_SAVED_KEY = '@nourish/saved-plans';
const DESTINATION = '@nourish/duo-preserved-saved-v2:snapshot';
const POINTER = '@nourish/duo-preserved-saved-v2:active';
type Preserved = {
  version: 2; ownerId: null; sourceKey: string; originalBytes: string;
  records: { id: string; kind: 'recognized' | 'unrecognized'; value: unknown }[];
};
export function inspectLegacy(bytes: string): Preserved {
  const parsed: unknown = JSON.parse(bytes);
  if (!Array.isArray(parsed)) throw new Error('Legacy saved plans are not an array. Originals retained.');
  const ids = new Set<string>();
  const records = parsed.map(value => {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || ids.has(value.id)) {
      throw new Error('Legacy record identity is missing or duplicated. Originals retained.');
    }
    ids.add(value.id);
    return { id: value.id, kind: isSavedPlan(value) ? 'recognized' as const : 'unrecognized' as const, value };
  });
  return { version: 2, ownerId: null, sourceKey: LEGACY_SAVED_KEY, originalBytes: bytes, records };
}
export async function readLegacySummary(storage: Storage) {
  const bytes = await storage.getItem(LEGACY_SAVED_KEY);
  if (bytes === null) return { total: 0, unrecognized: 0 };
  const result = inspectLegacy(bytes);
  return { total: result.records.length, unrecognized: result.records.filter(r => r.kind === 'unrecognized').length };
}

/**
 * Explicit preservation operation, never invoked automatically by the app.
 * Source and unknown values are retained, owner stays null; no signer claims records.
 */
export async function preserveLegacySavedPlans(storage: Storage): Promise<Preserved | null> {
  const original = await storage.getItem(LEGACY_SAVED_KEY);
  if (original === null) return null;
  const candidate = inspectLegacy(original);
  const bytes = JSON.stringify(candidate);
  const existing = await storage.getItem(DESTINATION);
  if (existing !== null && existing !== bytes) {
    throw new Error('A different preserved snapshot exists. Manual review required; nothing replaced.');
  }
  if (existing === null) await storage.setItem(DESTINATION, bytes);
  const stored = await storage.getItem(DESTINATION);
  if (stored !== bytes) throw new Error('Preserved destination differs. Active pointer unchanged.');
  const roundTrip = JSON.parse(stored) as Preserved;
  const revalidated = inspectLegacy(roundTrip.originalBytes);
  if (JSON.stringify(revalidated) !== bytes || roundTrip.ownerId !== null ||
      roundTrip.records.length !== candidate.records.length ||
      roundTrip.records.some((r, i) => r.id !== candidate.records[i].id ||
        JSON.stringify(r.value) !== JSON.stringify(candidate.records[i].value))) {
    throw new Error('Preservation counts, identities or content differ. Active pointer unchanged.');
  }
  if (await storage.getItem(LEGACY_SAVED_KEY) !== original) {
    throw new Error('Original changed during preservation. Active pointer unchanged.');
  }
  if (await storage.getItem(POINTER) !== DESTINATION) await storage.setItem(POINTER, DESTINATION);
  return roundTrip;
}

// Deliberately no automatic ownership resolver, source deletion, or filtering write.
export type { SavedPlan };
