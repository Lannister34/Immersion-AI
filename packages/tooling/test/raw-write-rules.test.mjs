import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareWithAllowList } from '../src/raw-writes/compare-with-allow-list.mjs';
import { findRawFileWrites } from '../src/raw-writes/find-raw-file-writes.mjs';
import { parseRawWriteAllowList } from '../src/raw-writes/raw-write-allow-list-codec.mjs';
import { RawWriteGateError } from '../src/raw-writes/raw-write-gate-error.mjs';
import { isRawWriteGatedFile } from '../src/raw-writes/raw-write-scope.mjs';

const FILE = 'apps/api/src/modules/архив/store.ts';

function callsIn(text) {
  return findRawFileWrites(FILE, text).map(({ call, line }) => `${call}:${line}`);
}

function allowListText(transitional, permanent = []) {
  return JSON.stringify({ transitional, permanent });
}

function entry(overrides = {}) {
  return { file: FILE, call: 'writeFile', count: 1, reason: 'Журнал дописывается потоком.', ...overrides };
}

describe('findRawFileWrites', () => {
  it('flags fs.writeFile, fs.copyFile, a nested promises member and a string-keyed member', () => {
    const text = [
      "import fs from 'node:fs/promises';",
      "import * as fsSync from 'node:fs';",
      "await fs.writeFile('a', 'b');",
      "await fs.copyFile('a', 'b');",
      "fsSync.promises.appendFile('a', 'b');",
      "fsSync['writeFileSync']('a', 'b');",
      "(fsSync as typeof fsSync).createWriteStream?.('a');",
    ].join('\n');

    assert.deepEqual(callsIn(text), [
      'writeFile:3',
      'copyFile:4',
      'appendFile:5',
      'writeFileSync:6',
      'createWriteStream:7',
    ]);
  });

  it('flags a named import from every fs module name, under its alias too', () => {
    const text = [
      "import { writeFile } from 'node:fs/promises';",
      "import { cp as copyTree } from 'fs/promises';",
      "import { appendFileSync } from 'fs';",
      "import { createWriteStream as openLog } from 'node:fs';",
      "await writeFile('a', 'b');",
      "await copyTree('a', 'b');",
      "appendFileSync('a', 'b');",
      "openLog('a');",
    ].join('\n');

    assert.deepEqual(callsIn(text), ['writeFile:5', 'cp:6', 'appendFileSync:7', 'createWriteStream:8']);
  });

  it('ignores reads, a local function named writeFile, a type-only import and a writeFile from another module', () => {
    const text = [
      "import fs from 'node:fs/promises';",
      "import type { writeFile as WriteFile } from 'node:fs/promises';",
      "import { writeFile as saveDraft } from './drafts.js';",
      "await fs.readFile('a', 'utf8');",
      'function writeFile(text: string): string { return text; }',
      "writeFile('локально');",
      "await saveDraft('черновик');",
      'type Writer = typeof WriteFile;',
    ].join('\n');

    assert.deepEqual(callsIn(text), []);
  });
});

describe('isRawWriteGatedFile', () => {
  it('gates API sources and exempts platform/storage, tests, test support and declarations', () => {
    assert.equal(isRawWriteGatedFile('apps/api/src/modules/chats/infrastructure/file-chat-repository.ts'), true);
    assert.equal(isRawWriteGatedFile('apps/api/src/server.ts'), true);
    for (const exempt of [
      'apps/api/src/platform/storage/atomic-file.ts',
      'apps/api/src/chats.test.ts',
      'apps/api/src/test-support/stored-chat-file.ts',
      'apps/api/src/types/env.d.ts',
      'apps/web/src/main.ts',
      'packages/domain/src/index.ts',
      'scripts/tool.ts',
    ]) {
      assert.equal(isRawWriteGatedFile(exempt), false, exempt);
    }
  });
});

describe('compareWithAllowList', () => {
  const found = (call, ...lines) => lines.map((line) => ({ call, file: FILE, line }));

  it('passes writes that match their entries exactly', () => {
    assert.deepEqual(compareWithAllowList(found('writeFile', 3), [entry()]), []);
  });

  it('reports an unlisted write with each of its lines', () => {
    assert.deepEqual(compareWithAllowList(found('copyFile', 9, 4), [entry()]), [
      { kind: 'unlisted', call: 'copyFile', file: FILE, lines: [4, 9] },
      { kind: 'stale', allowed: 1, call: 'writeFile', file: FILE, found: 0 },
    ]);
  });

  it('reports a count over the entry and an entry over the count', () => {
    assert.deepEqual(compareWithAllowList(found('writeFile', 3, 8), [entry()]), [
      { kind: 'exceeds', allowed: 1, call: 'writeFile', file: FILE, found: 2, lines: [3, 8] },
    ]);
    assert.deepEqual(compareWithAllowList(found('writeFile', 3), [entry({ count: 2 })]), [
      { kind: 'stale', allowed: 2, call: 'writeFile', file: FILE, found: 1 },
    ]);
  });
});

describe('parseRawWriteAllowList', () => {
  it('reads both lists, keeping each entry with its category and reason', () => {
    const entries = parseRawWriteAllowList(allowListText([entry()], [entry({ call: 'createWriteStream' })]));

    assert.deepEqual(entries, [
      { call: 'writeFile', category: 'transitional', count: 1, file: FILE, reason: 'Журнал дописывается потоком.' },
      {
        call: 'createWriteStream',
        category: 'permanent',
        count: 1,
        file: FILE,
        reason: 'Журнал дописывается потоком.',
      },
    ]);
  });

  for (const [name, text] of [
    ['text that is not JSON', '{'],
    ['a missing list', JSON.stringify({ transitional: [] })],
    ['an unknown list', JSON.stringify({ transitional: [], permanent: [], forever: [] })],
    ['an unknown call', allowListText([entry({ call: 'readFile' })])],
    ['a zero count', allowListText([entry({ count: 0 })])],
    ['a fractional count', allowListText([entry({ count: 1.5 })])],
    ['a blank reason', allowListText([entry({ reason: '  ' })])],
    ['an extra key', allowListText([{ ...entry(), owner: 'runtime' }])],
    ['one write listed twice', allowListText([entry()], [entry({ count: 2 })])],
  ]) {
    it(`refuses ${name}`, () => {
      assert.throws(() => parseRawWriteAllowList(text), RawWriteGateError);
    });
  }
});
