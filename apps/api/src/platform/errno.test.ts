import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { errnoCodeOf, hasErrnoCode } from './errno.js';

describe('errnoCodeOf', () => {
  it('reads the code node:fs reports when a directory is read as a file', async () => {
    const error: unknown = await fs.readFile(os.tmpdir()).then(
      () => null,
      (rejection: unknown) => rejection,
    );

    expect(errnoCodeOf(error)).toBe('EISDIR');
  });

  it.each([new Error('EISDIR'), 'EISDIR', null, undefined, { code: 21 }])('reads no code from %j', (value) => {
    expect(errnoCodeOf(value)).toBeNull();
  });
});

describe('hasErrnoCode', () => {
  it('matches the code node:fs reports for a missing file, and only that code', async () => {
    const missing = path.join(os.tmpdir(), `immersion-missing-${process.pid}`, 'absent.json');
    const error: unknown = await fs.stat(missing).then(
      () => null,
      (rejection: unknown) => rejection,
    );

    expect(hasErrnoCode(error, 'ENOENT')).toBe(true);
    expect(hasErrnoCode(error, 'EPERM')).toBe(false);
  });

  it('narrows a matched error to an errno exception that carries the failing path', async () => {
    const missing = path.join(os.tmpdir(), `immersion-missing-${process.pid}`, 'absent.json');
    const error: unknown = await fs.stat(missing).then(
      () => null,
      (rejection: unknown) => rejection,
    );

    if (!hasErrnoCode(error, 'ENOENT')) throw new Error('Expected an ENOENT rejection');
    expect(error.path).toBe(missing);
  });

  it.each([
    new Error('ENOENT'),
    'ENOENT',
    null,
    undefined,
    { code: 2 },
  ])('does not match %j, which carries no errno code', (value) => {
    expect(hasErrnoCode(value, 'ENOENT')).toBe(false);
  });

  it('does not match a plain object that only carries the code', () => {
    expect(hasErrnoCode({ code: 'ENOENT' }, 'ENOENT')).toBe(false);
  });
});
