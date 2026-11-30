import { emptyWorkspace, validateWorkspace, type Storage, type Workspace } from './workspace-types';

// The queue spans provider remounts. Keys are captured, never read from a later session.
const queues = new Map<string, Promise<unknown>>();
let revision = 0;
export function createWorkspaceStore(storage: Storage, ownerId: string, sessionId: string) {
  if (!ownerId || !sessionId) throw new Error('An authenticated workspace identity is required.');
  const root = `@nourish/duo-workspace-v1:${encodeURIComponent(ownerId)}`;
  const pointer = `${root}:active`;
  let active = true;
  const assertActive = () => { if (!active) throw new Error('Workspace session ended.'); };
  return {
    close() { active = false; },
    async read(): Promise<Workspace> {
      await queues.get(root)?.catch(() => undefined);
      assertActive();
      const key = await storage.getItem(pointer);
      assertActive();
      if (key === null) return emptyWorkspace(ownerId);
      if (!key.startsWith(`${root}:revision:`)) throw new Error('Workspace pointer is invalid. Originals retained.');
      const raw = await storage.getItem(key);
      assertActive();
      if (raw === null) throw new Error('Workspace revision is missing. Originals retained.');
      const parsed: unknown = JSON.parse(raw);
      validateWorkspace(parsed, ownerId);
      return parsed;
    },
    write(next: Workspace): Promise<void> {
      validateWorkspace(next, ownerId);
      const bytes = JSON.stringify(next);
      const key = `${root}:revision:${Date.now()}-${++revision}`;
      const operation = (queues.get(root) ?? Promise.resolve()).catch(() => undefined).then(async () => {
        assertActive();
        // Append-only revision: a failed write/verification never replaces the active revision.
        await storage.setItem(key, bytes);
        const roundTrip = await storage.getItem(key);
        assertActive();
        if (roundTrip !== bytes) throw new Error('Workspace write could not be verified. Prior revision retained.');
        validateWorkspace(JSON.parse(roundTrip), ownerId);
        await storage.setItem(pointer, key);
      });
      queues.set(root, operation);
      const cleanup = () => { if (queues.get(root) === operation) queues.delete(root); };
      void operation.then(cleanup, cleanup);
      return operation;
    },
  };
}
