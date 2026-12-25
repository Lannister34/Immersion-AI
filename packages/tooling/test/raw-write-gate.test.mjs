import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runRawWriteGate } from '../src/raw-writes/raw-write-gate.mjs';
import { RawWriteGateError } from '../src/raw-writes/raw-write-gate-error.mjs';
import { createGateRepository } from './gate-repository.mjs';

const ALLOW_LIST = 'packages/tooling/raw-write-allow-list.json';
const LOG_FILE = 'apps/api/src/modules/runtime/infrastructure/журнал.ts';
const RAW_WRITE = "import fs from 'node:fs/promises';\nawait fs.writeFile('a.json', '{}');\n";
const LOG_STREAM = "import { createWriteStream } from 'node:fs';\nexport const log = createWriteStream('log.txt');\n";

function allowListOf(permanent = []) {
  return `${JSON.stringify({ transitional: [], permanent }, null, 2)}\n`;
}

function createRepository() {
  const repository = createGateRepository({ prefix: 'immersion-raw-writes-', cli: 'raw-writes/check-raw-writes.mjs' });
  const { work, write } = repository;
  write(ALLOW_LIST, allowListOf());
  return {
    ...repository,
    run: () => runRawWriteGate({ root: work, allowListPath: path.join(work, ALLOW_LIST) }),
  };
}

describe('the raw-write gate', () => {
  it('fails a raw write in an API source and names its line', () => {
    const repository = createRepository();
    repository.track('apps/api/src/modules/chats/store.ts', RAW_WRITE);

    const { exitCode, lines } = repository.run();

    assert.equal(exitCode, 1);
    assert.equal(
      lines[0],
      'apps/api/src/modules/chats/store.ts:2: raw-write: writeFile writes a file outside apps/api/src/platform/storage',
    );
    assert.match(lines.at(-1), /packages\/tooling\/raw-write-allow-list\.json/);
  });

  it('passes raw writes in platform/storage, tests, test support and untracked files', () => {
    const repository = createRepository();
    repository.track('apps/api/src/platform/storage/atomic-file.ts', RAW_WRITE);
    repository.track('apps/api/src/chats.test.ts', RAW_WRITE);
    repository.track('apps/api/src/test-support/stored-chat-file.ts', RAW_WRITE);
    repository.write('apps/api/src/scratch.ts', RAW_WRITE);

    assert.deepEqual(repository.run(), { exitCode: 0, lines: [] });
  });

  it('passes a write its allow-list entry names with the same count, and fails once the write is gone', () => {
    const repository = createRepository();
    repository.write(
      ALLOW_LIST,
      allowListOf([{ file: LOG_FILE, call: 'createWriteStream', count: 1, reason: 'Поток журнала.' }]),
    );
    repository.track(LOG_FILE, LOG_STREAM);

    assert.deepEqual(repository.run(), { exitCode: 0, lines: [] });

    repository.track(LOG_FILE, 'export const log = null;\n');
    const { exitCode, lines } = repository.run();

    assert.equal(exitCode, 1);
    assert.equal(
      lines[0],
      `${ALLOW_LIST}: ${LOG_FILE} allows 1 createWriteStream calls and has 0; lower or remove the entry`,
    );
  });

  it('refuses to run without its allow-list or with a malformed one', () => {
    const repository = createRepository();
    repository.remove(ALLOW_LIST);

    assert.throws(() => repository.run(), RawWriteGateError);

    repository.write(ALLOW_LIST, '{"transitional": []}');
    assert.throws(
      () => repository.run(),
      (error) => error instanceof RawWriteGateError && error.message.startsWith(ALLOW_LIST),
    );
  });

  it('exits 1 from its command line on a raw write, 0 on a clean tree and 2 without an allow-list', () => {
    const repository = createRepository();
    const check = repository.installCli();
    repository.track('apps/api/src/modules/chats/store.ts', 'export const clean = true;\n');

    assert.equal(check().status, 0);

    repository.track('apps/api/src/modules/chats/store.ts', RAW_WRITE);
    const failed = check();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /store\.ts:2: raw-write: writeFile/);

    repository.remove(ALLOW_LIST);
    const broken = check();
    assert.equal(broken.status, 2);
    assert.match(broken.stderr, /raw-write-allow-list\.json is missing/);
  });
});
