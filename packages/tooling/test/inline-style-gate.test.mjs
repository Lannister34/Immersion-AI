import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runInlineStyleGate } from '../src/inline-styles/inline-style-gate.mjs';
import { InlineStyleGateError } from '../src/inline-styles/inline-style-gate-error.mjs';
import { createGateRepository } from './gate-repository.mjs';

const COMPONENT = 'apps/web/src/modules/chats/components/счётчик.tsx';
const FIXED = "export const Mark = () => (\n  <i style={{ color: 'red' }} />\n);\n";
const COMPUTED = 'export const Mark = ({ width }: MarkProps) => <i style={{ width }} />;\n';

function createRepository() {
  const repository = createGateRepository({
    prefix: 'immersion-inline-styles-',
    cli: 'inline-styles/check-inline-styles.mjs',
  });
  return { ...repository, run: () => runInlineStyleGate({ root: repository.work }) };
}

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
    repository.remove('apps/web/src/gone.tsx');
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
