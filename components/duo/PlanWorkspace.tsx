import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { useDuoWorkspace } from '@/context/DuoWorkspaceContext';
import { useContentFeed } from '@/context/ContentFeedContext';
import { canAccessMeal, canCustomizeMeal } from '@/constants/access';
import { useSubscription } from '@/lib/revenuecat';
import { useTrial } from '@/lib/trial';
import type { Meal, MealIngredient } from '@/constants/meals';
import type { SavedPlan } from '@/lib/duo/workspace-types';
import { useWorkspaceLayout, WorkspacePanes } from './ResponsiveWorkspace';

type Mode = 'library' | 'saved' | 'meal';
type Item = { id: string; meal: Meal; plan?: SavedPlan; title: string; subtitle: string };

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

export default function PlanWorkspace({ mode = 'library' }: { mode?: Mode }) {
  const colors = useColors();
  const duo = useDuoWorkspace();
  const { state, loaded, error, status, legacy } = duo;
  const { meals } = useContentFeed();
  const { access, isLoading: subLoading } = useSubscription();
  const { isActive: isTrial, isLoading: trialLoading } = useTrial();
  const params = useLocalSearchParams<{ id?: string; savedId?: string }>();
  const routeMealId = Array.isArray(params.id) ? params.id[0] : params.id;
  const routeSavedId = Array.isArray(params.savedId) ? params.savedId[0] : params.savedId;
  const accessFlags = { isPremium: access.isPremium, isFounderDiamond: access.isFounderDiamond, isTrial };

  const [actionError, setActionError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(mode === 'meal');
  const report = useCallback((p: Promise<void>) => {
    setActionError(null);
    p.catch((e: unknown) => setActionError(e instanceof Error ? e.message : 'The change did not complete.'));
  }, []);

  const { onLayout, regions } = useWorkspaceLayout();

  const items = useMemo<Item[]>(() => {
    if (mode === 'saved') return state.plans.map((plan): Item | null => {
      const meal = plan.snapshot ?? meals.find(m => m.id === plan.mealId);
      return meal ? { id: plan.id, meal, plan, title: plan.name, subtitle: plan.mealTitle } : null;
    }).filter((x): x is Item => !!x);
    return meals.map(meal => ({ id: meal.id, meal, title: meal.title, subtitle: `${meal.prepTime} · ${meal.servings} ${meal.servings === 1 ? 'serving' : 'servings'}` }));
  }, [mode, state.plans, meals]);

  // Meal route: select once per stable meal/saved ID after the workspace is loaded.
  const routeSelected = useRef<string | null>(null);
  useEffect(() => {
    if (mode !== 'meal' || !loaded || error) return;
    const key = routeSavedId ? `saved:${routeSavedId}` : routeMealId ? `meal:${routeMealId}` : null;
    if (!key || routeSelected.current === key) return;
    const plan = routeSavedId ? state.plans.find(p => p.id === routeSavedId) : undefined;
    const meal = plan?.snapshot ?? meals.find(m => m.id === (plan?.mealId ?? routeMealId));
    if (!meal) return;
    routeSelected.current = key;
    if (state.selectedDraftId === key) return;
    report(duo.selectMeal(meal, plan));
  }, [mode, loaded, error, routeMealId, routeSavedId, state.plans, state.selectedDraftId, meals, duo, report]);

  const draft = state.selectedDraftId ? state.drafts[state.selectedDraftId] ?? null : null;
  const writable = loaded && !error;

  const choose = (item: Item) => {
    if (!canAccessMeal(item.meal.id, accessFlags) || (item.plan && !canCustomizeMeal(item.meal.id, accessFlags))) {
      router.push('/paywall');
      return;
    }
    setDetailOpen(true);
    report(duo.selectMeal(item.meal, item.plan));
  };

  // Scroll anchor: stable item ID plus offset from that row's top.
  const listId = `plan-list:${mode}`;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const rowY = useRef<Record<string, number>>({});
  const restoredFor = useRef<string | null>(null);
  const savedAnchor = state.anchors[listId];
  const listWidth = regions?.list?.width ?? 0;
  const tryRestore = useCallback(() => {
    const key = `${listWidth}:${loaded}`;
    if (!loaded || !listWidth || restoredFor.current === key) return;
    if (!savedAnchor) { restoredFor.current = key; return; }
    const y = rowY.current[savedAnchor.itemId];
    if (y === undefined) return;
    restoredFor.current = key;
    scrollRef.current?.scrollTo({ y: Math.max(0, y + savedAnchor.offset), animated: false });
  }, [listWidth, loaded, savedAnchor]);
  useEffect(() => { tryRestore(); }, [tryRestore]);
  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!writable) return;
    const y = e.nativeEvent.contentOffset.y;
    let best: { id: string; top: number } | null = null;
    for (const item of items) {
      const top = rowY.current[item.id];
      if (top !== undefined && top <= y + 1 && (!best || top > best.top)) best = { id: item.id, top };
    }
    if (!best) { const first = items[0]; if (!first || rowY.current[first.id] === undefined) return; best = { id: first.id, top: rowY.current[first.id] }; }
    report(duo.recordAnchor(listId, { itemId: best.id, offset: Math.round(y - best.top) }));
  };

  const banner = (
    <>
      {error ? <Notice tone="error" text={error} colors={colors} /> : null}
      {actionError && !error ? <Notice tone="error" text={actionError} colors={colors} /> : null}
      {legacy.total > 0 ? (
        <Notice tone="info" colors={colors} testID="duo-legacy-count"
          text={`${legacy.total} saved ${legacy.total === 1 ? 'plan' : 'plans'} from before accounts ${legacy.total === 1 ? 'is' : 'are'} on this device and not assigned to anyone${legacy.unrecognized ? ` (${legacy.unrecognized} not recognized)` : ''}. Nothing was moved.`} />
      ) : null}
      {legacy.error ? <Notice tone="info" text={legacy.error} colors={colors} /> : null}
    </>
  );

  const loading = (!loaded && !error) || subLoading || trialLoading;
  const expanded = !!regions?.expanded;

  const list = (
    <View style={styles.fill}>
      <View style={styles.paneHeader}>
        <Text style={[styles.kicker, { color: colors.accent }]}>{mode === 'saved' ? 'SAVED PLANS' : 'LIBRARY'}</Text>
        <Text testID="duo-composition" accessibilityLabel={`${expanded ? 'Expanded' : 'Compact'} composition`}
          style={[styles.small, { color: colors.mutedForeground }]}>{expanded ? 'Expanded composition' : 'Compact composition'}</Text>
      </View>
      {mode === 'library' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Saved plans"
          testID="duo-saved-plans-link"
          onPress={() => router.navigate('/saved' as never)}
          style={[styles.savedPlansLink, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Feather name="bookmark" size={18} color={colors.primary} />
          <Text style={[styles.rowTitle, styles.fill, { color: colors.foreground }]}>Saved plans</Text>
          <Feather name="chevron-right" size={18} color={colors.primary} />
        </Pressable>
      ) : null}
      {banner}
      {loading ? <Skeleton colors={colors} /> : items.length === 0 ? (
        <View style={styles.empty}>
          <Feather name="bookmark" size={26} color={colors.primary} />
          <Text style={[styles.title, { color: colors.foreground }]}>{mode === 'saved' ? 'No saved plans yet' : 'The library is empty right now'}</Text>
          <Text style={[styles.body, { color: colors.mutedForeground }]}>{mode === 'saved' ? 'Open a recipe, make it yours, and save it by name.' : 'Recipes appear here once content has loaded.'}</Text>
        </View>
      ) : (
        <ScrollView ref={scrollRef} testID="duo-plan-list" accessibilityLabel="Duo plan list"
          onMomentumScrollEnd={onScrollEnd} onScrollEndDrag={onScrollEnd} scrollEventThrottle={16}
          contentContainerStyle={styles.listContent}>
          {items.map(item => {
            const locked = !canAccessMeal(item.meal.id, accessFlags);
            const draftKey = item.plan ? `saved:${item.plan.id}` : `meal:${item.meal.id}`;
            const selected = state.selectedDraftId === draftKey;
            return (
              <View key={item.id} onLayout={e => { rowY.current[item.id] = e.nativeEvent.layout.y; tryRestore(); }}>
                <Pressable accessibilityRole="button" testID={`duo-row-${item.id}`}
                  accessibilityLabel={`${item.title}${locked ? ', locked' : ''}`} accessibilityState={{ selected }}
                  onPress={() => choose(item)}
                  style={[styles.row, { backgroundColor: selected ? colors.secondary : colors.card, borderColor: selected ? colors.primary : colors.border }]}>
                  <Image source={{ uri: item.meal.image }} style={styles.thumb} />
                  <View style={styles.fill}>
                    <Text style={[styles.rowTitle, { color: colors.foreground }]}>{item.title}</Text>
                    <Text style={[styles.small, { color: colors.mutedForeground }]}>{item.subtitle}</Text>
                  </View>
                  <Feather name={locked ? 'lock' : 'chevron-right'} size={18} color={colors.primary} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const detail = draft ? (
    <Editor key={draft.id} draftId={draft.id} canCustomize={canCustomizeMeal(draft.meal.id, accessFlags)}
      writable={writable} onBack={expanded ? undefined : () => setDetailOpen(false)} report={report} />
  ) : (
    <View style={styles.empty}>
      <Feather name="book-open" size={26} color={colors.primary} />
      <Text style={[styles.title, { color: colors.foreground }]}>Choose a recipe</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>Your editing draft stays here when the screen changes shape.</Text>
      {!expanded ? banner : null}
    </View>
  );

  const showDetailCompact = detailOpen && !!draft;
  return (
    <View onLayout={onLayout} style={[styles.fill, { backgroundColor: colors.background }]}>
      <WorkspacePanes regions={regions} compactDetail={showDetailCompact} primary={list} secondary={detail}
        secondaryStyle={{ borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.border }} />
    </View>
  );
}

function Editor({ draftId, canCustomize, writable, onBack, report }: {
  draftId: string; canCustomize: boolean; writable: boolean; onBack?: () => void; report: (p: Promise<void>) => void;
}) {
  const colors = useColors();
  const duo = useDuoWorkspace();
  const draft = duo.state.drafts[draftId];
  if (!draft) return null;
  const meal = draft.meal;
  const editable = writable && canCustomize;
  const update = (patch: Parameters<typeof duo.updateDraft>[1]) => report(duo.updateDraft(draftId, patch));
  const setIngredients = (next: MealIngredient[]) => update({ ingredients: next });
  const step = (ing: MealIngredient, d: number) => {
    const amount = Math.max(0.25, Math.round((ing.amount + d) * 4) / 4);
    update({ amountText: { ...draft.amountText, [ing.id]: fmt(amount) },
      ingredients: draft.ingredients.map(i => (i.id === ing.id ? { ...i, amount } : i)) });
  };
  const typeAmount = (ing: MealIngredient, text: string) => {
    const amount = Number.parseFloat(text);
    update({ amountText: { ...draft.amountText, [ing.id]: text },
      ingredients: Number.isFinite(amount) && amount > 0
        ? draft.ingredients.map(i => (i.id === ing.id ? { ...i, amount } : i)) : draft.ingredients });
  };
  const customAmount = Number.parseFloat(draft.customAmount);
  const canAdd = editable && !!draft.customName.trim() && Number.isFinite(customAmount) && customAmount > 0;
  const addCustom = () => {
    if (!canAdd) return;
    const ingredient: MealIngredient = { id: `custom-${draftId}-${draft.ingredients.length}-${Date.now()}`,
      name: draft.customName.trim(), amount: customAmount, unit: draft.customUnit.trim() || 'serving', calories: 25, protein: 1, fiber: 1 };
    update({ ingredients: [...draft.ingredients, ingredient], customName: '', customAmount: '1', customUnit: 'serving' });
  };
  const canSave = editable && !!draft.name.trim() && duo.status !== 'saving';
  const input = [styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }];

  return (
    <ScrollView contentContainerStyle={styles.editor} keyboardShouldPersistTaps="handled">
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back to plan list" testID="duo-back" onPress={onBack} style={styles.back}>
          <Feather name="arrow-left" size={18} color={colors.primary} />
          <Text style={[styles.rowTitle, { color: colors.primary }]}>Plans</Text>
        </Pressable>
      ) : null}
      <Image source={{ uri: meal.image }} style={styles.hero} accessibilityIgnoresInvertColors />
      <Text style={[styles.kicker, { color: colors.accent }]}>{draft.savedPlanId ? 'SAVED PLAN DRAFT' : 'NEW PLAN DRAFT'}</Text>
      <Text style={[styles.heading, { color: colors.foreground }]}>{meal.title}</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>{meal.description}</Text>

      <Text style={[styles.label, { color: colors.foreground }]}>Plan name</Text>
      <TextInput accessibilityLabel="Plan name" testID="plan-name" value={draft.name} editable={editable}
        onChangeText={name => update({ name })}
        onSelectionChange={e => update({ selection: e.nativeEvent.selection })}
        placeholder="Name this version" placeholderTextColor={colors.mutedForeground} style={input} />

      <Text style={[styles.label, { color: colors.foreground }]}>Ingredients</Text>
      {draft.ingredients.map(ing => (
        <View key={ing.id} testID={`duo-ingredient-${ing.id}`} style={[styles.ingRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.fill}>
            <Text style={[styles.rowTitle, { color: colors.foreground }]}>{ing.name}</Text>
            {!editable ? <Text style={[styles.small, { color: colors.mutedForeground }]}>{fmt(ing.amount)} {ing.unit}</Text> : null}
          </View>
          {editable ? (
            <View style={styles.controls}>
              <IconButton icon="minus" label={`Decrease ${ing.name}`} onPress={() => step(ing, -0.25)} />
              <TextInput accessibilityLabel={`${ing.name} amount in ${ing.unit}`} keyboardType="decimal-pad"
                value={draft.amountText[ing.id] ?? fmt(ing.amount)} onChangeText={t => typeAmount(ing, t)}
                style={[input, styles.amount]} />
              <Text style={[styles.small, { color: colors.mutedForeground }]}>{ing.unit}</Text>
              <IconButton icon="plus" label={`Increase ${ing.name}`} onPress={() => step(ing, 0.25)} />
              <IconButton icon="x" label={`Remove ${ing.name}`} onPress={() => setIngredients(draft.ingredients.filter(i => i.id !== ing.id))} />
            </View>
          ) : null}
        </View>
      ))}

      {editable ? (
        <View style={[styles.card, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.kicker, { color: colors.primary }]}>CUSTOM INGREDIENT</Text>
          <TextInput accessibilityLabel="Custom ingredient name" value={draft.customName} onChangeText={customName => update({ customName })}
            placeholder="e.g. Toasted pumpkin seeds" placeholderTextColor={colors.mutedForeground} style={input} />
          <View style={styles.controls}>
            <TextInput accessibilityLabel="Custom ingredient amount" keyboardType="decimal-pad" value={draft.customAmount}
              onChangeText={customAmount => update({ customAmount })} style={[input, styles.amount]} />
            <TextInput accessibilityLabel="Custom ingredient unit" value={draft.customUnit}
              onChangeText={customUnit => update({ customUnit })} style={[input, styles.fill]} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Add custom ingredient" accessibilityState={{ disabled: !canAdd }}
            disabled={!canAdd} onPress={addCustom} style={[styles.secondaryButton, { borderColor: colors.primary, opacity: canAdd ? 1 : 0.5 }]}>
            <Text style={[styles.rowTitle, { color: colors.primary }]}>Add ingredient</Text>
          </Pressable>
          <Text style={[styles.small, { color: colors.mutedForeground }]}>Added ingredients use a small nutrition estimate.</Text>
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="View membership options to customize" onPress={() => router.push('/paywall')}
          style={[styles.secondaryButton, { borderColor: colors.primary }]}>
          <Text style={[styles.rowTitle, { color: colors.primary }]}>Membership unlocks editing and saving</Text>
        </Pressable>
      )}

      <Text style={[styles.label, { color: colors.foreground }]}>How to prepare</Text>
      {meal.instructions.map((s, i) => (
        <View key={`${i}-${s}`} style={styles.stepRow}>
          <View style={[styles.stepNum, { backgroundColor: colors.accent }]}><Text style={[styles.rowTitle, { color: colors.accentForeground }]}>{i + 1}</Text></View>
          <Text style={[styles.body, styles.fill, { color: colors.foreground }]}>{s}</Text>
        </View>
      ))}

      <Pressable accessibilityRole="button" accessibilityLabel="Save plan" testID="save-plan-duo" accessibilityState={{ disabled: !canSave }}
        disabled={!canSave} onPress={() => report(duo.commitDraft(draftId))}
        style={[styles.primaryButton, { backgroundColor: colors.primary, opacity: canSave ? 1 : 0.5 }]}>
        <Text style={[styles.rowTitle, { color: colors.primaryForeground }]}>{duo.status === 'saving' ? 'Saving…' : 'Save plan'}</Text>
      </Pressable>
      <View accessibilityLiveRegion="polite" style={styles.status}>
        {duo.status === 'saved' ? (
          <Text testID="draft-saved-status" accessibilityLabel="Draft saved on this device" style={[styles.small, { color: colors.primary }]}>Draft saved on this device</Text>
        ) : duo.status === 'saving' ? (
          <Text style={[styles.small, { color: colors.mutedForeground }]}>Saving to this device…</Text>
        ) : duo.status === 'error' ? (
          <Text style={[styles.small, { color: colors.destructive }]}>Not saved. See the message above.</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

function IconButton({ icon, label, onPress }: { icon: 'minus' | 'plus' | 'x'; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={[styles.iconButton, { borderColor: colors.border, backgroundColor: icon === 'plus' ? colors.secondary : 'transparent' }]}>
      <Feather name={icon} size={16} color={colors.primary} />
    </Pressable>
  );
}

function Notice({ text, tone, colors, testID }: { text: string; tone: 'error' | 'info'; colors: ReturnType<typeof useColors>; testID?: string }) {
  return (
    <View testID={testID} accessibilityRole="alert" style={[styles.notice, { backgroundColor: tone === 'error' ? colors.card : colors.secondary, borderColor: tone === 'error' ? colors.destructive : colors.accent }]}>
      <Feather name={tone === 'error' ? 'alert-circle' : 'info'} size={16} color={tone === 'error' ? colors.destructive : colors.primary} />
      <Text style={[styles.small, styles.fill, { color: colors.foreground }]}>{text}</Text>
    </View>
  );
}

function Skeleton({ colors }: { colors: ReturnType<typeof useColors> }) {
  return (
    <View accessibilityLabel="Loading plans" style={styles.listContent}>
      {[0, 1, 2, 3].map(i => <View key={i} style={[styles.row, { backgroundColor: colors.muted, borderColor: colors.muted, height: 76 }]} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pane: { overflow: 'hidden' },
  paneHeader: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, gap: 2 },
  savedPlansLink: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1 },
  kicker: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2 },
  heading: { fontSize: 26, fontWeight: '700' },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 16, fontWeight: '700', marginTop: 12 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  listContent: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12, borderWidth: 1, minHeight: 64 },
  thumb: { width: 56, height: 56, borderRadius: 10 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  editor: { padding: 16, gap: 10, paddingBottom: 48 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  hero: { width: '100%', aspectRatio: 16 / 9, borderRadius: 14 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  ingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, borderWidth: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  amount: { width: 72, textAlign: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 12, borderRadius: 12, gap: 8 },
  secondaryButton: { minHeight: 44, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryButton: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  stepRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  status: { minHeight: 22, alignItems: 'center' },
  notice: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginBottom: 8, padding: 10, borderRadius: 10, borderWidth: 1, alignItems: 'flex-start' },
});
