import path from 'node:path';
import { BaselineFile } from './baseline-file.mjs';
import { countBaselineCodec } from './count-baseline-format.mjs';
import { compareWithBaseline, lowerBaseline } from './count-baseline-ratchet.mjs';
import { describeOver, describeRules, describeStale } from './rule-count-report.mjs';

function countByRule(violations) {
  if (violations.length === 0) return null;
  const counts = {};
  for (const { rule } of violations) counts[rule] = (counts[rule] ?? 0) + 1;
  return counts;
}

export function runRuleCountGate({ root, baselinePath, update, updateCommand, rules, example, violations, GateError }) {
  const label = path.relative(root, baselinePath).replaceAll(path.sep, '/');
  const codec = countBaselineCodec({
    keys: new Set(rules.map(({ id }) => id)),
    entry: 'a list of rule counts',
    example,
    GateError,
  });
  const found = new Map([...violations].map(([file, list]) => [file, countByRule(list)]));
  const baselineFile = new BaselineFile({ path: baselinePath, label, codec, GateError });
  const baseline = update
    ? baselineFile.lower((current) => lowerBaseline(found, current))
    : (baselineFile.read() ?? new Map());

  const { over, stale } = compareWithBaseline(found, baseline);
  const exceeded = new Set(over.flatMap((entry) => entry.exceeded));
  const lines = [];
  for (const entry of over) {
    const shown = violations.get(entry.file).filter(({ rule }) => entry.exceeded.includes(rule));
    lines.push(...describeOver({ ...entry, violations: shown }, label));
  }
  for (const entry of stale) lines.push(...describeStale(entry, label, updateCommand));
  if (over.length > 0) lines.push(...describeRules(rules, exceeded, label));
  return { exitCode: lines.length > 0 ? 1 : 0, lines };
}
