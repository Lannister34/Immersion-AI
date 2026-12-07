import path from 'node:path';
import { readTextIfPresent } from '../files/read-text-if-present.mjs';
import { listTrackedFilesForGate } from '../git/tracked-files-for-gate.mjs';
import { compareWithAllowList } from './compare-with-allow-list.mjs';
import { findRawFileWrites } from './find-raw-file-writes.mjs';
import { parseRawWriteAllowList } from './raw-write-allow-list-codec.mjs';
import { RawWriteGateError } from './raw-write-gate-error.mjs';
import { describeRawWriteViolation, explainRawWriteGate } from './raw-write-report.mjs';
import { isRawWriteGatedFile } from './raw-write-scope.mjs';

function readAllowList(allowListPath, label) {
  const text = readTextIfPresent(allowListPath, label, RawWriteGateError);
  if (text === null) throw new RawWriteGateError(`${label} is missing; restore it with git checkout -- ${label}`);
  try {
    return parseRawWriteAllowList(text);
  } catch (error) {
    if (!(error instanceof RawWriteGateError)) throw error;
    throw new RawWriteGateError(`${label} ${error.message}`);
  }
}

function scanRawWrites(root) {
  const found = [];
  for (const file of listTrackedFilesForGate(root, 'raw-write gate', RawWriteGateError)) {
    if (!isRawWriteGatedFile(file)) continue;
    const text = readTextIfPresent(path.join(root, file), file, RawWriteGateError);
    if (text === null) continue;
    for (const write of findRawFileWrites(file, text)) found.push({ ...write, file });
  }
  return found;
}

export function runRawWriteGate({ root, allowListPath }) {
  const label = path.relative(root, allowListPath).replaceAll(path.sep, '/');
  const allowList = readAllowList(allowListPath, label);
  const violations = compareWithAllowList(scanRawWrites(root), allowList);
  if (violations.length === 0) return { exitCode: 0, lines: [] };
  const lines = violations.flatMap((violation) => describeRawWriteViolation(violation, label));
  return { exitCode: 1, lines: [...lines, explainRawWriteGate(label)] };
}
