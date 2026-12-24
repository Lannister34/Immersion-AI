export interface ScrollGeometry {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
}

export function isNearBottom({ clientHeight, scrollHeight, scrollTop }: ScrollGeometry, thresholdPx: number): boolean {
  return scrollHeight - scrollTop - clientHeight <= thresholdPx;
}
