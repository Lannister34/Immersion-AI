import path from 'node:path';
import { readTextIfPresent } from '../files/read-text-if-present.mjs';
import { listTrackedFilesForGate } from '../git/tracked-files-for-gate.mjs';
import { findFixedInlineStyles } from './find-fixed-inline-styles.mjs';
import { InlineStyleGateError } from './inline-style-gate-error.mjs';
import { describeFixedInlineStyle, explainInlineStyleGate } from './inline-style-report.mjs';
import { isInlineStyleGatedFile } from './inline-style-scope.mjs';

export function runInlineStyleGate({ root }) {
  const lines = [];
  for (const file of listTrackedFilesForGate(root, 'inline-style gate', InlineStyleGateError)) {
    if (!isInlineStyleGatedFile(file)) continue;
    const text = readTextIfPresent(path.join(root, file), file, InlineStyleGateError);
    if (text === null) continue;
    for (const fixed of findFixedInlineStyles(file, text)) lines.push(describeFixedInlineStyle(file, fixed));
  }
  if (lines.length === 0) return { exitCode: 0, lines };
  return { exitCode: 1, lines: [...lines, explainInlineStyleGate()] };
}
