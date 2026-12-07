function keyOf({ file, call }) {
  return `${file}\0${call}`;
}

function byFileAndCall(left, right) {
  const leftKey = keyOf(left);
  const rightKey = keyOf(right);
  if (leftKey < rightKey) return -1;
  return leftKey > rightKey ? 1 : 0;
}

export function compareWithAllowList(found, allowList) {
  const groups = new Map();
  for (const write of found) {
    const key = keyOf(write);
    const group = groups.get(key) ?? { call: write.call, file: write.file, lines: [] };
    group.lines.push(write.line);
    groups.set(key, group);
  }
  const allowed = new Map(allowList.map((entry) => [keyOf(entry), entry]));
  const violations = [];
  for (const [key, { call, file, lines }] of groups) {
    const entry = allowed.get(key);
    const sortedLines = [...lines].sort((left, right) => left - right);
    if (entry === undefined) violations.push({ kind: 'unlisted', call, file, lines: sortedLines });
    else if (lines.length > entry.count) {
      violations.push({ kind: 'exceeds', allowed: entry.count, call, file, found: lines.length, lines: sortedLines });
    }
  }
  for (const [key, entry] of allowed) {
    const foundCount = groups.get(key)?.lines.length ?? 0;
    if (foundCount < entry.count) {
      violations.push({ kind: 'stale', allowed: entry.count, call: entry.call, file: entry.file, found: foundCount });
    }
  }
  return violations.sort(byFileAndCall);
}
