import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lintWithRepositoryConfig, repositoryLintPlugins } from './lint-with-repository-config.mjs';

const PLUGIN = 'packages/tooling/src/lint-plugins/settled-wait-only.grit';
const WEB_TEST = 'apps/web/src/modules/fixture.test.ts';

function lintWait(fileName, wait) {
  return lintWithRepositoryConfig(fileName, `import { vi } from 'vitest';\n\nawait ${wait};\n`);
}

describe('settled wait gate', () => {
  it('is loaded by the repository biome.json', () => {
    assert.ok(repositoryLintPlugins().includes(`./${PLUGIN}`), `plugins: ${repositoryLintPlugins()}`);
  });

  for (const wait of [
    'vi.waitFor(() => undefined)',
    'vi.waitFor(() => undefined, { timeout: 5 })',
    'vi.waitFor<void>(() => undefined)',
    'vi.waitUntil(() => true)',
    'vi.waitUntil<boolean>(() => true, 5)',
  ]) {
    it(`fails lint on ${wait} in a web test`, () => {
      const { status, output } = lintWait(WEB_TEST, wait);

      assert.notEqual(status, 0, output);
      assert.match(output, /a wait of vi gives up after one second/);
    });
  }

  it('passes the helper that owns the wait', () => {
    const { status, output } = lintWait(
      'apps/web/src/test-support/wait-until-passes.ts',
      'vi.waitFor(() => undefined, { timeout: 5 })',
    );

    assert.equal(status, 0, output);
  });

  it('passes a wait of vi in an API test, where ADR-0005 allows it', () => {
    const { status, output } = lintWait('apps/api/src/modules/fixture.test.ts', 'vi.waitFor(() => undefined)');

    assert.equal(status, 0, output);
  });

  it('passes a wait of Testing Library', () => {
    const { status, output } = lintWithRepositoryConfig(
      'apps/web/src/modules/fixture.test.tsx',
      "import { waitFor } from '@testing-library/react';\n\nawait waitFor(() => undefined);\n",
    );

    assert.equal(status, 0, output);
  });
});
