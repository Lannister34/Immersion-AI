import path from 'node:path';
import { runRuleCountGate } from '../baseline/rule-count-gate.mjs';
import { causeOf } from '../errors/cause-of.mjs';
import { readTextIfPresent } from '../files/read-text-if-present.mjs';
import { listTrackedFilesForGate } from '../git/tracked-files-for-gate.mjs';
import { API_MODULE_EDGES, PACKAGE_IMPORT_ALLOWANCES } from './boundary-config.mjs';
import { BoundaryGateError } from './boundary-gate-error.mjs';
import { BOUNDARY_RULES } from './boundary-rules.mjs';
import { isBoundaryGatedFile, isPackageManifest } from './boundary-scope.mjs';
import { findBoundaryViolations } from './find-boundary-violations.mjs';

const WORKSPACE_PACKAGE_NAME = /^@immersion\/([^/]+)$/;
const DEFAULT_CONFIG = { apiModuleEdges: API_MODULE_EDGES, packageImportAllowances: PACKAGE_IMPORT_ALLOWANCES };

function exportKeysOf(file, text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch (error) {
    throw new BoundaryGateError(`${file} is not valid JSON (${causeOf(error)})`);
  }
  const name = WORKSPACE_PACKAGE_NAME.exec(manifest?.name ?? '')?.[1];
  if (name === undefined) return null;
  const { exports } = manifest;
  if (exports === undefined || exports === null) return [name, new Set()];
  if (typeof exports === 'string') return [name, new Set(['.'])];
  return [name, new Set(Object.keys(exports))];
}

function readWorkspace(root) {
  const sources = new Map();
  const packageExports = new Map();
  for (const file of listTrackedFilesForGate(root, 'boundary gate', BoundaryGateError)) {
    const gated = isBoundaryGatedFile(file);
    if (!gated && !isPackageManifest(file)) continue;
    const text = readTextIfPresent(path.join(root, file), file, BoundaryGateError);
    if (text === null) continue;
    if (gated) {
      sources.set(file, text);
      continue;
    }
    const entry = exportKeysOf(file, text);
    if (entry !== null) packageExports.set(...entry);
  }
  return { sources, packageExports };
}

export function runBoundaryGate({ root, baselinePath, update, updateCommand, config = DEFAULT_CONFIG }) {
  const { sources, packageExports } = readWorkspace(root);
  return runRuleCountGate({
    root,
    baselinePath,
    update,
    updateCommand,
    rules: BOUNDARY_RULES,
    example: 'api-module-surface:1',
    violations: findBoundaryViolations({ sources, packageExports, config, GateError: BoundaryGateError }),
    GateError: BoundaryGateError,
  });
}
