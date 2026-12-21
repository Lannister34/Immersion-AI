import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { apiModuleSurfaceRule } from '../src/boundaries/api-module-surface-rule.mjs';
import { apiUnusedSurfaceExportRule } from '../src/boundaries/api-unused-surface-export-rule.mjs';
import { runBoundaryGate } from '../src/boundaries/boundary-gate.mjs';
import { BoundaryGateError } from '../src/boundaries/boundary-gate-error.mjs';
import { isolatedGitEnvironment, mustGitIn } from './isolated-git.mjs';

const TOOLING_SOURCES = fileURLToPath(new URL('../src', import.meta.url));
const TOOLING_MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));
const BASELINE = 'packages/tooling/boundary-baseline.json';
const UPDATE = 'node check-boundaries.mjs --update-baseline';
const CLOSING = `${BASELINE} only shrinks; the owner alone records an exception in it.`;
const CONFIG = {
  apiModuleEdges: { chats: [], generation: ['chats'] },
  packageImportAllowances: {},
};
const CHATS_INDEX = 'apps/api/src/modules/chats/index.ts';
const CHAT_FILE = 'apps/api/src/modules/chats/chat.ts';
const REPLY = 'apps/api/src/modules/generation/reply.ts';
const THROUGH_INDEX = "import { chatTitle } from '../chats/index.js';\nexport const title = chatTitle;\n";
const DEEP = "import { chatTitle } from '../chats/chat.js';\nexport const title = chatTitle;\n";
const temporaryRoots = [];
const temporaryLinks = [];

function createRepository() {
  const root = mkdtempSync(path.join(tmpdir(), 'immersion-boundaries-'));
  temporaryRoots.push(root);
  const work = path.join(root, 'work');
  mkdirSync(work);
  const env = isolatedGitEnvironment(root);
  mustGitIn(work, env, 'init', '-q', '-b', 'main');

  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    writeFileSync(path.join(work, file), content);
  };
  const track = (file, content) => {
    write(file, content);
    mustGitIn(work, env, 'add', '--', file);
  };
  const run = (update = false) =>
    runBoundaryGate({
      root: work,
      baselinePath: path.join(work, BASELINE),
      update,
      updateCommand: UPDATE,
      config: CONFIG,
    });
  const baseline = () => readFileSync(path.join(work, BASELINE), 'utf8');
  const installCli = () => {
    const sources = path.join(work, 'packages/tooling/src');
    const modules = path.join(work, 'packages/tooling/node_modules');
    cpSync(TOOLING_SOURCES, sources, { recursive: true });
    symlinkSync(TOOLING_MODULES, modules, 'junction');
    temporaryLinks.push(modules);
    const cli = path.join(sources, 'boundaries/check-boundaries.mjs');
    return (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env });
  };
  track(CHATS_INDEX, "export { chatTitle } from './chat.js';\n");
  track(CHAT_FILE, "export const chatTitle = 'chat';\n");

  return { baseline, installCli, run, track, work, write };
}

afterEach(() => {
  for (const link of temporaryLinks.splice(0)) unlinkSync(link);
  for (const root of temporaryRoots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe('the boundary gate', () => {
  it('passes a repository whose modules meet through their indexes', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(REPLY, THROUGH_INDEX);

    assert.deepEqual(repository.run(), { exitCode: 0, lines: [] });
  });

  it('catches a deep import the baseline does not list and states the rule it broke', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(REPLY, DEEP);

    assert.deepEqual(repository.run(), {
      exitCode: 1,
      lines: [
        `${CHATS_INDEX}: api-unused-surface-export:1 where ${BASELINE} allows none`,
        `  ${CHATS_INDEX}:1:10: api-unused-surface-export: exports chatTitle, which nothing outside module chats imports`,
        `${REPLY}: api-module-surface:1 where ${BASELINE} allows none`,
        `  ${REPLY}:1:1: api-module-surface: imports modules/chats/chat.ts, inside module chats; ` +
          'import modules/chats/index.ts instead',
        `api-module-surface: ${apiModuleSurfaceRule.statement}`,
        `api-unused-surface-export: ${apiUnusedSurfaceExportRule.statement}`,
        CLOSING,
      ],
    });
  });

  it('reads the subpaths a workspace package exports from its package.json', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(REPLY, THROUGH_INDEX);
    repository.track(
      'packages/contracts/package.json',
      JSON.stringify({
        name: '@immersion/contracts',
        exports: { '.': './dist/index.js', './chats': './dist/chats/index.js' },
      }),
    );
    repository.track(
      'apps/api/src/modules/generation/types.ts',
      "import type { Chat } from '@immersion/contracts/chats';\nimport type { Raw } from '@immersion/contracts/chats/raw';\nexport type Pair = [Chat, Raw];\n",
    );

    const { exitCode, lines } = repository.run();

    assert.equal(exitCode, 1);
    assert.deepEqual(lines.slice(0, 2), [
      `apps/api/src/modules/generation/types.ts: package-subpath:1 where ${BASELINE} allows none`,
      '  apps/api/src/modules/generation/types.ts:2:1: package-subpath: imports @immersion/contracts/chats/raw, ' +
        'but packages/contracts/package.json exports no ./chats/raw',
    ]);
  });

  it('records the current violations without a baseline, then only lowers them and never adds one', () => {
    const repository = createRepository();
    repository.track(REPLY, DEEP);

    assert.deepEqual(repository.run(true), { exitCode: 0, lines: [] });
    const recorded = `{\n  "${CHATS_INDEX}": "api-unused-surface-export:1",\n  "${REPLY}": "api-module-surface:1"\n}\n`;
    assert.equal(repository.baseline(), recorded);

    repository.track('apps/api/src/modules/generation/second.ts', DEEP);
    assert.equal(repository.run(true).exitCode, 1);
    assert.equal(repository.baseline(), recorded);

    repository.write('apps/api/src/modules/generation/second.ts', THROUGH_INDEX);
    repository.write(REPLY, THROUGH_INDEX);
    assert.deepEqual(repository.run().lines, [
      `${CHATS_INDEX}: no violation where ${BASELINE} still allows api-unused-surface-export:1; run ${UPDATE}`,
      `${REPLY}: no violation where ${BASELINE} still allows api-module-surface:1; run ${UPDATE}`,
    ]);
    assert.deepEqual(repository.run(true), { exitCode: 0, lines: [] });
    assert.equal(repository.baseline(), '{}\n');
  });

  it('passes indexing importing chats against an empty baseline under the repository table', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(
      'apps/api/src/modules/indexing/chat-index.ts',
      "import { chatTitle } from '../chats/index.js';\nexport const indexed = chatTitle;\n",
    );

    assert.deepEqual(
      runBoundaryGate({
        root: repository.work,
        baselinePath: path.join(repository.work, BASELINE),
        update: false,
        updateCommand: UPDATE,
      }),
      { exitCode: 0, lines: [] },
    );
  });

  it('skips a tracked file deleted from the working tree', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(REPLY, THROUGH_INDEX);
    repository.track('apps/api/src/modules/generation/gone.ts', DEEP);
    rmSync(path.join(repository.work, 'apps/api/src/modules/generation/gone.ts'));

    assert.deepEqual(repository.run(), { exitCode: 0, lines: [] });
  });

  it('reads a string exports field as the bare name only, and a missing one as no subpath at all', () => {
    const repository = createRepository();
    repository.track(BASELINE, '{}\n');
    repository.track(REPLY, THROUGH_INDEX);
    repository.track('packages/domain/package.json', JSON.stringify({ name: '@immersion/domain', exports: './x.js' }));
    repository.track('packages/tooling/package.json', JSON.stringify({ name: '@immersion/tooling' }));
    repository.track(
      'apps/api/src/modules/generation/uses.ts',
      "import type { A } from '@immersion/domain';\nimport type { B } from '@immersion/domain/chats';\n" +
        "import type { C } from '@immersion/tooling';\nexport type D = [A, B, C];\n",
    );

    const { lines } = repository.run();

    assert.deepEqual(
      lines.filter((line) => line.startsWith('  ')).map((line) => line.split(': package-subpath: ')[0]),
      ['  apps/api/src/modules/generation/uses.ts:2:1', '  apps/api/src/modules/generation/uses.ts:3:1'],
    );
  });

  it('refuses a workspace package.json that is not valid JSON', () => {
    const repository = createRepository();
    repository.track('packages/domain/package.json', '{ "name": ');

    assert.throws(
      () => repository.run(),
      (error) => error instanceof BoundaryGateError && error.message.includes('packages/domain/package.json'),
    );
  });

  it('refuses a cyclic module edge table', () => {
    const repository = createRepository();
    assert.throws(
      () =>
        runBoundaryGate({
          root: repository.work,
          baselinePath: path.join(repository.work, BASELINE),
          update: false,
          updateCommand: UPDATE,
          config: { ...CONFIG, apiModuleEdges: { chats: ['generation'], generation: ['chats'] } },
        }),
      BoundaryGateError,
    );
  });

  it('exits 1 from the CLI on a violation, and 2 on an unknown argument or an unreadable baseline', () => {
    const repository = createRepository();
    const cli = repository.installCli();
    repository.track(REPLY, DEEP);
    repository.track(BASELINE, '{}\n');

    const failed = cli();
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(failed.stderr, /api-module-surface/);

    const unknown = cli('--fix');
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /unknown argument --fix/);

    repository.write(BASELINE, '{ "broken": ');
    const broken = cli();
    assert.equal(broken.status, 2);
    assert.match(broken.stderr, /is not valid JSON/);
  });
});
