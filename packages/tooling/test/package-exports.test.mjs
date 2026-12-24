import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { REPOSITORY } from './repository-git.mjs';

const PACKAGES = ['packages/contracts', 'packages/domain'];

function conditionsOf(subpath) {
  return [
    ['source', `./src/${subpath}/index.ts`],
    ['types', `./dist/${subpath}/index.d.ts`],
    ['default', `./dist/${subpath}/index.js`],
  ];
}

function exportsProblems(exports, sourceExists) {
  return Object.entries(exports).flatMap(([key, entry]) => {
    const expected = conditionsOf(key.replace(/^\.\//u, ''));
    const found = Object.entries(entry);

    if (JSON.stringify(found) !== JSON.stringify(expected)) {
      return [`${key} is ${JSON.stringify(entry)}, not ${JSON.stringify(Object.fromEntries(expected))} in this order`];
    }
    return sourceExists(entry.source) ? [] : [`${key} names ${entry.source}, which does not exist`];
  });
}

describe('the exports of the workspace packages', () => {
  it('refuses an entry whose source is missing, comes after a condition that wins first, or names no file', () => {
    const source = './src/chats/index.ts';
    const types = './dist/chats/index.d.ts';
    const built = './dist/chats/index.js';
    const problemsOf = (entry, exists = true) => exportsProblems({ './chats': entry }, () => exists).length;

    assert.equal(problemsOf({ source, types, default: built }), 0);
    assert.equal(problemsOf({ types, default: built }), 1);
    assert.equal(problemsOf({ types, source, default: built }), 1);
    assert.equal(problemsOf({ types, default: built, source }), 1);
    assert.equal(problemsOf({ source: './src/chats.ts', types, default: built }), 1);
    assert.equal(problemsOf(source), 1);
    assert.equal(problemsOf({ source, types, default: built }, false), 1);
  });

  for (const folder of PACKAGES) {
    it(`point every subpath of ${folder} at an existing source first, then at its built types and code`, () => {
      const { exports } = JSON.parse(readFileSync(path.join(REPOSITORY, folder, 'package.json'), 'utf8'));

      assert.notDeepEqual(exports, {});
      assert.deepEqual(
        exportsProblems(exports, (file) => existsSync(path.join(REPOSITORY, folder, file))),
        [],
      );
    });
  }
});
