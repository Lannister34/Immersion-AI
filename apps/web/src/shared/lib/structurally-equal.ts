const COMPARED_BY_CONTENT = ['[object Array]', '[object Object]'];

function typeTag(value: unknown): string {
  return Object.prototype.toString.call(value);
}

export function structurallyEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  if (typeTag(left) !== typeTag(right) || !COMPARED_BY_CONTENT.includes(typeTag(left))) return false;

  const leftEntries = Object.entries(left);
  const rightRecord = right as Record<string, unknown>;

  return (
    leftEntries.length === Object.keys(right).length &&
    leftEntries.every(([key, value]) => key in rightRecord && structurallyEqual(value, rightRecord[key]))
  );
}
