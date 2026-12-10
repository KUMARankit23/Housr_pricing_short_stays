/** Recharts passes null (not undefined) for a night with no price: draw nothing there. */
export function isPlotPoint<T extends { cx?: number | null; cy?: number | null }>(point: T): point is T & { cx: number; cy: number } {
  const { cx, cy } = point;
  return typeof cx === 'number' && typeof cy === 'number' && Number.isFinite(cx) && Number.isFinite(cy);
}
