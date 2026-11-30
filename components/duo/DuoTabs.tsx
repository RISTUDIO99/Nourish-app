import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Slot, router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

// Native flex allocation follows live view bounds; Slot stays mounted on resize.
type Tab = { key: string; label: string; icon: 'sun' | 'map' | 'book-open' | 'shopping-bag' | 'activity'; href?: string };
const TABS: Tab[] = [
  { key: 'today', label: 'Today', icon: 'sun', href: '/' },
  { key: 'journey', label: 'Journey', icon: 'map', href: '/journey' },
  { key: 'library', label: 'Library', icon: 'book-open', href: '/library' },
  { key: 'grocery', label: 'Grocery', icon: 'shopping-bag', href: '/grocery' },
  { key: 'track', label: 'Track', icon: 'activity' },
];

export default function DuoTabs() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [trackOpen, setTrackOpen] = useState(false);

  const active = (t: Tab) => t.key === 'track' ? trackOpen
    : !trackOpen && (t.href === '/' ? pathname === '/' : pathname.startsWith(t.href ?? '~') || (t.key === 'library' && pathname.startsWith('/saved')));

  return (
    <View testID="duo-shell" style={[styles.root, { backgroundColor: colors.background }]}>
          <View style={styles.content}>
            <Slot />
            {trackOpen ? (
              <View testID="duo-track-gated" accessibilityViewIsModal style={[StyleSheet.absoluteFill, styles.panel, { backgroundColor: colors.background }]}>
                <Feather name="lock" size={26} color={colors.primary} />
                <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Tracking is not open yet</Text>
                <Text style={[styles.body, { color: colors.mutedForeground }]}>
                  Tracking and insights stay closed until their design is confirmed. Nothing is recorded here.
                </Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close Track panel" onPress={() => setTrackOpen(false)}
                  style={[styles.close, { borderColor: colors.primary }]}>
                  <Text style={[styles.label, { color: colors.primary }]}>Back</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
          <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: colors.card, borderColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 6) }]}>
            {TABS.map(t => {
              const on = active(t);
              return (
                <Pressable key={t.key} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }}
                  testID={`duo-tab-${t.key}`}
                  onPress={() => { if (t.href) { setTrackOpen(false); router.navigate(t.href as never); } else setTrackOpen(true); }}
                  style={styles.tab}>
                  <Feather name={t.icon} size={20} color={on ? colors.primary : colors.mutedForeground} />
                  <Text numberOfLines={1} style={[styles.tabLabel, { color: on ? colors.primary : colors.mutedForeground }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1 },
  panel: { alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  label: { fontSize: 15, fontWeight: '600' },
  close: { minHeight: 44, minWidth: 120, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tabLabel: { fontSize: 12, fontWeight: '600' },
});
