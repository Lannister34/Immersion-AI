import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const FILE_ROLE_GATE = 'packages/tooling/src/file-roles/check-file-roles.mjs';
const LAUNCHER_GATE = 'packages/tooling/src/launchers/check-launchers.mjs';
const SIGNATURE_GATE = 'packages/tooling/src/signatures/check-signatures.mjs';
const BOUNDARY_GATE = 'packages/tooling/src/boundaries/check-boundaries.mjs';
const RAW_WRITE_GATE = 'packages/tooling/src/raw-writes/check-raw-writes.mjs';
const INLINE_STYLE_GATE = 'packages/tooling/src/inline-styles/check-inline-styles.mjs';

function lintSteps() {
  const manifest = JSON.parse(readFileSync(path.join(REPOSITORY, 'package.json'), 'utf8'));
  return manifest.scripts.lint.split('&&').map((step) => step.trim());
}

describe('lint script', () => {
  it('runs the comment gate, the file-role, launcher, signature, boundary, raw-write and inline-style gates as steps whose failure fails lint', () => {
    const steps = lintSteps();

    assert.ok(steps.includes('devkit-comments'), `lint steps: ${steps.join(' | ')}`);
    for (const gate of [
      FILE_ROLE_GATE,
      LAUNCHER_GATE,
      SIGNATURE_GATE,
      BOUNDARY_GATE,
      RAW_WRITE_GATE,
      INLINE_STYLE_GATE,
    ]) {
      assert.ok(steps.includes(`node ${gate}`), `lint steps: ${steps.join(' | ')}`);
      assert.ok(existsSync(path.join(REPOSITORY, gate)));
    }
  });
});
