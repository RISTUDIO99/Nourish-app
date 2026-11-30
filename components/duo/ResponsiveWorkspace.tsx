import { type ReactNode, useCallback, useState } from 'react';
import { type LayoutChangeEvent, type StyleProp, StyleSheet, View, type ViewStyle, useWindowDimensions } from 'react-native';
import { minimumPaneWidth, type Rect, WORKSPACE_GAP, workspaceRegions } from '@/lib/duo/geometry';

/** Allocated view bounds are authoritative. onLayout runs again during resizing;
 * useWindowDimensions keeps the text-size content requirement live as well. */
export function useWorkspaceLayout() {
  const { fontScale } = useWindowDimensions();
  const [bounds, setBounds] = useState<Rect | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBounds(previous => previous?.width === width && previous.height === height
      ? previous : { x: 0, y: 0, width, height });
  }, []);
  return { bounds, onLayout, regions: bounds ? workspaceRegions(bounds, minimumPaneWidth(fontScale)) : null };
}

type Regions = ReturnType<typeof workspaceRegions> | null;
const rectStyle = (rect: Rect | null | undefined): ViewStyle =>
  rect ? { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height } : {};

/** Stable wrappers: resizing never reparents/remounts list or editor children.
 * The inactive compact pane remains mounted but hidden and non-interactive. */
export function WorkspacePanes({ regions, compactDetail, primary, secondary, secondaryStyle }: {
  regions: Regions; compactDetail: boolean; primary: ReactNode; secondary: ReactNode;
  secondaryStyle?: StyleProp<ViewStyle>;
}) {
  const primaryVisible = !!regions?.list && (regions.expanded || !compactDetail);
  const secondaryVisible = !!regions?.detail && (regions.expanded || compactDetail);
  return <>
    <View testID="workspace-primary-pane" accessibilityElementsHidden={!primaryVisible}
      importantForAccessibility={primaryVisible ? 'auto' : 'no-hide-descendants'}
      style={[styles.pane, rectStyle(regions?.list), !primaryVisible && styles.hidden]}>{primary}</View>
    <View testID="workspace-secondary-pane" accessibilityElementsHidden={!secondaryVisible}
      importantForAccessibility={secondaryVisible ? 'auto' : 'no-hide-descendants'}
      style={[styles.pane, rectStyle(regions?.detail), regions?.expanded && secondaryStyle,
        !secondaryVisible && styles.hidden]}>{secondary}</View>
  </>;
}

/** Today retains one page scroll and identical child order at every width.
 * Only the two stable wrappers' styles change when both content panes fit. */
export function WorkspaceColumns({ primary, secondary, secondaryTopInset = 0, enabled = true }: {
  primary: ReactNode; secondary: ReactNode; secondaryTopInset?: number; enabled?: boolean;
}) {
  const { onLayout, regions } = useWorkspaceLayout();
  const expanded = enabled && !!regions?.expanded;
  return <View testID="today-workspace" onLayout={onLayout} style={[styles.columns, expanded && styles.expanded]}>
    <View testID="today-primary-pane" style={expanded ? { width: regions?.list?.width } : styles.full}>{primary}</View>
    <View testID="today-secondary-pane" style={expanded
      ? { width: regions?.detail?.width, paddingTop: secondaryTopInset } : styles.full}>{secondary}</View>
  </View>;
}

const styles = StyleSheet.create({
  pane: { overflow: 'hidden' },
  hidden: { display: 'none' },
  full: { width: '100%' },
  columns: { alignSelf: 'stretch' },
  expanded: { flexDirection: 'row', alignItems: 'flex-start', gap: WORKSPACE_GAP },
});
