import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInlineStyleGate } from '../src/inline-styles/inline-style-gate.mjs';
import { InlineStyleGateError } from '../src/inline-styles/inline-style-gate-error.mjs';
import { isolatedGitEnvironment, mustGitIn } from './isolated-git.mjs';

const TOOLING_SOURCES = fileURLToPath(new URL('../src', import.meta.url));
const TOOLING_MODULES = fileURLToPath(new URL('../node_modules', import.meta.url));
const COMPONENT = 'apps/web/src/modules/chats/components/счётчик.tsx';
const FIXED = "export const Mark = () => (\n  <i style={{ color: 'red' }} />\n);\n";
const COMPUTED = 'export const Mark = ({ width }: MarkProps) => <i style={{ width }} />;\n';
const temporaryRoots = [];
const temporaryLinks = [];

function createRepository() {
  const root = mkdtempSync(path.join(tmpdir(), 'immersion-inline-styles-'));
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
  const installCli = () => {
    const sources = path.join(work, 'packages/tooling/src');
    const modules = path.join(work, 'packages/tooling/node_modules');
    cpSync(TOOLING_SOURCES, sources, { recursive: true });
    symlinkSync(TOOLING_MODULES, modules, 'junction');
    temporaryLinks.push(modules);
    const cli = path.join(sources, 'inline-styles/check-inline-styles.mjs');
    return () => spawnSync(process.execPath, [cli], { cwd: root, encoding: 'utf8', env });
  };

  return { installCli, root, run: () => runInlineStyleGate({ root: work }), track, work, write };
}

afterEach(() => {
  for (const link of temporaryLinks.splice(0)) {
    unlinkSync(link);
  }
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('the inline-style gate', () => {
  it('fails a fixed inline style, names its line and property, and says where the value belongs', () => {
    const repository = createRepository();
    repository.track(COMPONENT, FIXED);

    const { exitCode, lines } = repository.run();

    assert.equal(exitCode, 1);
    assert.equal(lines[0], `${COMPONENT}:2: inline-style: color is fixed`);
    assert.match(lines.at(-1), /a class in apps\/web\/src\/styles/);
  });

  it('passes a computed inline style, a file outside the web sources, an untracked file and a deleted one', () => {
    const repository = createRepository();
    repository.track(COMPONENT, COMPUTED);
    repository.track('docs/example.tsx', FIXED);
    repository.track('apps/web/src/gone.tsx', FIXED);
    rmSync(path.join(repository.work, 'apps/web/src/gone.tsx'));
    repository.write('apps/web/src/scratch.tsx', FIXED);

    assert.deepEqual(repository.run(), { exitCode: 0, lines: [] });
  });

  it('refuses to scan when git cannot list the tracked files', () => {
    const missing = path.join(createRepository().root, 'missing');

    assert.throws(
      () => runInlineStyleGate({ root: missing }),
      (error) =>
        error instanceof InlineStyleGateError &&
        error.message.startsWith(`the inline-style gate reads the tracked files of ${missing}, and git failed: `),
    );
  });

  it('exits 1 from the command line on a fixed inline style and 0 once the value is computed', () => {
    const repository = createRepository();
    const cli = repository.installCli();
    repository.track(COMPONENT, FIXED);

    const failing = cli();
    assert.equal(failing.status, 1);
    assert.equal(failing.stderr.split('\n')[0], `${COMPONENT}:2: inline-style: color is fixed`);

    repository.track(COMPONENT, COMPUTED);
    const passing = cli();
    assert.equal(passing.status, 0, passing.stderr);
  });
});
