import React from 'react';
import { DuoWorkspaceProvider, useDuoWorkspace } from './DuoWorkspaceContext';
export type { SavedPlan } from '@/lib/duo/workspace-types';

export function SavedPlansProvider({ children }: { children: React.ReactNode }) {
  return <DuoWorkspaceProvider>{children}</DuoWorkspaceProvider>;
}
export function useSavedPlans() {
  const { state, loaded, savePlan, updatePlan, deletePlan } = useDuoWorkspace();
  return { plans: state.plans, isLoaded: loaded, savePlan, updatePlan, deletePlan };
}
