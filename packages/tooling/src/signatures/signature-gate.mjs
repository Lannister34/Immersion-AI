import path from 'node:path';
import { runRuleCountGate } from '../baseline/rule-count-gate.mjs';
import { readTextIfPresent } from '../files/read-text-if-present.mjs';
import { listTrackedFilesForGate } from '../git/tracked-files-for-gate.mjs';
import { findSignatureViolations } from './find-signature-violations.mjs';
import { SignatureGateError } from './signature-gate-error.mjs';
import { SIGNATURE_RULES } from './signature-rules.mjs';
import { signatureScopeOf } from './signature-scope.mjs';

function scanViolations(root) {
  const violations = new Map();
  for (const file of listTrackedFilesForGate(root, 'signature gate', SignatureGateError)) {
    const scope = signatureScopeOf(file);
    if (scope === null) continue;
    const text = readTextIfPresent(path.join(root, file), file, SignatureGateError);
    if (text !== null) violations.set(file, findSignatureViolations(file, text, scope));
  }
  return violations;
}

export function runSignatureGate({ root, baselinePath, update, updateCommand }) {
  return runRuleCountGate({
    root,
    baselinePath,
    update,
    updateCommand,
    rules: SIGNATURE_RULES,
    example: 'explicit-return-type:2',
    violations: scanViolations(root),
    GateError: SignatureGateError,
  });
}
