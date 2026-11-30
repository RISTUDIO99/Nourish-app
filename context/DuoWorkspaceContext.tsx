import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@clerk/expo';
import { useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Meal } from '@/constants/meals';
import { createWorkspaceStore } from '@/lib/duo/workspace-store';
import { readLegacySummary } from '@/lib/duo/preservation';
import { emptyWorkspace, type PlanDraft, type SavedPlan, type ScrollAnchor, type Workspace } from '@/lib/duo/workspace-types';

type DuoValue = {
  state: Workspace; loaded: boolean; error: string | null;
  status: 'ready' | 'saving' | 'saved' | 'error';
  legacy: { total: number; unrecognized: number; error: string | null };
  selectMeal: (meal: Meal, plan?: SavedPlan) => Promise<void>;
  updateDraft: (id: string, patch: Partial<Omit<PlanDraft, 'id' | 'meal' | 'savedPlanId'>>) => Promise<void>;
  commitDraft: (id: string) => Promise<void>;
  recordAnchor: (listId: string, anchor: ScrollAnchor) => Promise<void>;
  savePlan: (plan: Omit<SavedPlan, 'id' | 'savedAt'>) => Promise<void>;
  updatePlan: (id: string, plan: Omit<SavedPlan, 'id' | 'savedAt'>) => Promise<void>;
  deletePlan: (id: string) => Promise<void>;
};
const Context = createContext<DuoValue | null>(null);
let serial = 0;
const newId = () => `plan-${Date.now()}-${++serial}`;

export function DuoWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { userId, sessionId, isSignedIn } = useAuth();
  const identity = isSignedIn && userId && sessionId ? { userId, sessionId } : null;
  return <AccountWorkspace key={identity ? `${identity.userId}:${identity.sessionId}` : 'signed-out'} identity={identity}>
    {children}
  </AccountWorkspace>;
}

function AccountWorkspace({ identity, children }: {
  identity: { userId: string; sessionId: string } | null; children: React.ReactNode;
}) {
  const userId = identity?.userId ?? '';
  const sessionId = identity?.sessionId ?? '';
  const queryClient = useQueryClient();
  const store = useMemo(() => identity ? createWorkspaceStore(AsyncStorage, userId, sessionId) : null, [userId, sessionId]);
  const [state, setState] = useState(() => emptyWorkspace(userId));
  const stateRef = useRef(state);
  const [loaded, setLoaded] = useState(false);
  const loadedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<string | null>(null);
  const [status, setStatus] = useState<DuoValue['status']>('ready');
  const [legacy, setLegacy] = useState<DuoValue['legacy']>({ total: 0, unrecognized: 0, error: null });
  const live = useRef(true);
  const operation = useRef(0);

  useEffect(() => {
    live.current = true;
    if (store) {
      void store.read().then(value => {
        if (!live.current) return;
        stateRef.current = value;
        setState(value);
        loadedRef.current = true;
        setLoaded(true);
      }).catch(() => {
        if (!live.current) return;
        const message = 'This account’s workspace could not be read. Existing data is unchanged; writing is blocked.';
        errorRef.current = message;
        setError(message);
        setStatus('error');
      });
      void readLegacySummary(AsyncStorage).then(summary => {
        if (live.current) setLegacy({ ...summary, error: null });
      }).catch(() => {
        if (live.current) setLegacy({ total: 0, unrecognized: 0, error: 'Unassigned originals need review. Nothing was replaced.' });
      });
    }
    return () => {
      live.current = false;
      loadedRef.current = false;
      store?.close();
      if (userId && sessionId) {
        const predicate = (query: { queryKey: readonly unknown[] }) =>
          query.queryKey.includes(userId) || query.queryKey.includes(sessionId);
        void queryClient.cancelQueries({ predicate });
        queryClient.removeQueries({ predicate });
      }
    };
  }, [store, queryClient, userId, sessionId]);

  const mutate = useCallback(async (change: (current: Workspace) => Workspace) => {
    if (!store || !live.current || !loadedRef.current || errorRef.current) throw new Error('Workspace is not writable.');
    const next = change(stateRef.current);
    if (JSON.stringify(next) === JSON.stringify(stateRef.current)) return;
    stateRef.current = next;
    setState(next);
    const currentOperation = ++operation.current;
    setStatus('saving');
    try {
      await store.write(next);
      if (live.current && currentOperation === operation.current) setStatus('saved');
    } catch {
      if (live.current) {
        const message = 'The latest changes were not saved. Prior revisions are retained. Stop editing and reload after checking device storage.';
        errorRef.current = message;
        setError(message);
        setStatus('error');
      }
      throw new Error('Workspace write did not complete.');
    }
  }, [store]);

  const selectMeal = useCallback(async (meal: Meal, plan?: SavedPlan) => {
    const id = plan ? `saved:${plan.id}` : `meal:${meal.id}`;
    await mutate(current => ({
      ...current, selectedDraftId: id,
      drafts: current.drafts[id] ? current.drafts : {
        ...current.drafts, [id]: {
          id, meal: plan?.snapshot ?? meal, savedPlanId: plan?.id ?? null,
          name: plan?.name ?? meal.title, ingredients: plan?.ingredients ?? meal.ingredients,
          customName: '', customAmount: '1', customUnit: 'serving', selection: null,
          amountText: {},
        },
      },
    }));
  }, [mutate]);
  const updateDraft = useCallback(async (id: string, patch: Partial<Omit<PlanDraft, 'id' | 'meal' | 'savedPlanId'>>) => {
    await mutate(current => {
      if (!current.drafts[id]) throw new Error('Draft not found.');
      return { ...current, drafts: { ...current.drafts, [id]: { ...current.drafts[id], ...patch } } };
    });
  }, [mutate]);
  const commitDraft = useCallback(async (id: string) => {
    await mutate(current => {
      const draft = current.drafts[id];
      if (!draft || !draft.name.trim()) throw new Error('A named draft is required.');
      const plan: SavedPlan = {
        id: draft.savedPlanId ?? newId(), name: draft.name.trim(), mealId: draft.meal.id,
        mealTitle: draft.meal.title, image: draft.meal.image, ingredients: draft.ingredients,
        savedAt: new Date().toISOString(), snapshot: draft.meal,
      };
      return {
        ...current, plans: [plan, ...current.plans.filter(p => p.id !== plan.id)],
        drafts: { ...current.drafts, [id]: { ...draft, savedPlanId: plan.id } },
      };
    });
  }, [mutate]);
  const recordAnchor = useCallback(async (listId: string, anchor: ScrollAnchor) => {
    if (JSON.stringify(stateRef.current.anchors[listId]) === JSON.stringify(anchor)) return;
    await mutate(current => ({ ...current, anchors: { ...current.anchors, [listId]: anchor } }));
  }, [mutate]);
  const savePlan = useCallback(async (plan: Omit<SavedPlan, 'id' | 'savedAt'>) => {
    await mutate(current => ({ ...current, plans: [{ ...plan, id: newId(), savedAt: new Date().toISOString() }, ...current.plans] }));
  }, [mutate]);
  const updatePlan = useCallback(async (id: string, plan: Omit<SavedPlan, 'id' | 'savedAt'>) => {
    await mutate(current => {
      if (!current.plans.some(p => p.id === id)) throw new Error('Saved plan not found in this account.');
      return { ...current, plans: current.plans.map(p => p.id === id ? { ...plan, id, savedAt: new Date().toISOString() } : p) };
    });
  }, [mutate]);
  const deletePlan = useCallback(async (id: string) => {
    // Logical removal only. Append-only prior revisions remain retained.
    await mutate(current => ({ ...current, plans: current.plans.filter(p => p.id !== id) }));
  }, [mutate]);
  const value: DuoValue = { state, loaded, error, status, legacy, selectMeal,
    updateDraft, commitDraft, recordAnchor, savePlan, updatePlan, deletePlan };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useDuoWorkspace() {
  const context = useContext(Context);
  if (!context) throw new Error('Duo workspace provider is required.');
  return context;
}
