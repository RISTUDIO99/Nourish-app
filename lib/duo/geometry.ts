export type Rect = { x: number; y: number; width: number; height: number };
export function intersects(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}
export const WORKSPACE_GAP = 24;

// Thumbnail + controls + readable title text + padding. These are content
// requirements, not a device size, orientation, idiom, or reported hinge angle.
export function minimumPaneWidth(fontScale: number) {
  return Math.round(Math.min(560, 112 + 30 * 7.5 * Math.min(Math.max(fontScale, 1), 2) + 24));
}

export function workspaceRegions(bounds: Rect, minPaneWidth = 320) {
  if (![bounds.x, bounds.y, bounds.width, bounds.height, minPaneWidth].every(Number.isFinite) ||
    bounds.width <= 0 || bounds.height <= 0 || minPaneWidth <= 0) {
    return { list: null, detail: null, expanded: false };
  }
  if (bounds.width >= minPaneWidth * 2 + WORKSPACE_GAP) {
    const listWidth = Math.max(minPaneWidth, bounds.width * 0.36);
    return { expanded: true,
      list: { ...bounds, width: listWidth },
      detail: { ...bounds, x: bounds.x + listWidth + WORKSPACE_GAP, width: bounds.width - listWidth - WORKSPACE_GAP } };
  }
  return { list: bounds, detail: bounds, expanded: false };
}
