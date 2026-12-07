import { describe, expect, it } from 'vitest';

import {
  RENAME_RETRY_DELAYS_MS,
  RenameStillLockedError,
  renameRefusingTransientLock,
  renameWithTransientLockRetry,
} from './rename-with-retry.js';

const FROM = '.Мой чат 🐉.jsonl.4242.uuid.tmp';
const TO = 'Мой чат 🐉.jsonl';

function errnoError(code: string): Error {
  return Object.assign(new Error(`${code}: rename`), { code, syscall: 'rename' });
}

interface ScriptedRename {
  readonly attempts: (readonly [string, string])[];
  readonly waits: number[];
  readonly run: (platform: NodeJS.Platform) => Promise<void>;
}

function scriptedRename(outcomes: readonly (Error | 'ok')[]): ScriptedRename {
  const attempts: (readonly [string, string])[] = [];
  const waits: number[] = [];

  return {
    attempts,
    waits,
    run: (platform) =>
      renameWithTransientLockRetry(FROM, TO, {
        platform,
        rename: async (from, to) => {
          const outcome = outcomes[attempts.length] ?? 'ok';
          attempts.push([from, to]);

          if (outcome !== 'ok') {
            throw outcome;
          }
        },
        wait: async (ms) => {
          waits.push(ms);
        },
      }),
  };
}

describe('renameWithTransientLockRetry', () => {
  it('retries a rename that Windows refuses with EPERM while another process holds the file', async () => {
    const rename = scriptedRename([errnoError('EPERM'), errnoError('EPERM'), 'ok']);

    await rename.run('win32');

    expect(rename.attempts).toEqual([
      [FROM, TO],
      [FROM, TO],
      [FROM, TO],
    ]);
    expect(rename.waits).toEqual([50, 100]);
  });

  it.each(['EACCES', 'EBUSY'])('retries a rename that Windows refuses with %s', async (code) => {
    const rename = scriptedRename([errnoError(code), 'ok']);

    await rename.run('win32');

    expect(rename.attempts).toHaveLength(2);
    expect(rename.waits).toEqual([50]);
  });

  it.each(['ENOENT', 'ENOSPC', 'EXDEV', 'EISDIR'])('rethrows %s at once, without waiting', async (code) => {
    const failure = errnoError(code);
    const rename = scriptedRename([failure]);

    await expect(rename.run('win32')).rejects.toBe(failure);
    expect(rename.attempts).toHaveLength(1);
    expect(rename.waits).toEqual([]);
  });

  it('rethrows an error without a code at once', async () => {
    const failure = new Error('rename broke');
    const rename = scriptedRename([failure]);

    await expect(rename.run('win32')).rejects.toBe(failure);
    expect(rename.waits).toEqual([]);
  });

  it('gives up after the last delay with a typed error that carries the last lock error', async () => {
    const failures = Array.from({ length: 6 }, () => errnoError('EBUSY'));
    const rename = scriptedRename(failures);

    const error = await rename.run('win32').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameStillLockedError);
    expect(error).toMatchObject({ from: FROM, to: TO, attempts: 6, cause: failures[5] });
    expect(rename.attempts).toHaveLength(6);
    expect(rename.waits).toEqual([50, 100, 200, 400, 800]);
  });

  it('waits at most 1.55 s in total before giving up', () => {
    expect(RENAME_RETRY_DELAYS_MS.reduce((total, delay) => total + delay, 0)).toBe(1550);
  });

  it('does not retry off Windows', async () => {
    const failure = errnoError('EPERM');
    const rename = scriptedRename([failure]);

    await expect(rename.run('linux')).rejects.toBe(failure);
    expect(rename.attempts).toHaveLength(1);
    expect(rename.waits).toEqual([]);
  });
});

describe('renameRefusingTransientLock', () => {
  function onceScripted(outcome: Error | 'ok') {
    const attempts: (readonly [string, string])[] = [];
    return {
      attempts,
      run: (platform: NodeJS.Platform) =>
        renameRefusingTransientLock(FROM, TO, {
          platform,
          rename: async (from, to) => {
            attempts.push([from, to]);
            if (outcome !== 'ok') {
              throw outcome;
            }
          },
        }),
    };
  }

  it('renames once when nothing holds the file', async () => {
    const rename = onceScripted('ok');

    await rename.run('win32');

    expect(rename.attempts).toEqual([[FROM, TO]]);
  });

  it.each([
    'EPERM',
    'EACCES',
    'EBUSY',
  ])('refuses a rename that Windows refuses with %s at the first attempt, with the typed lock error', async (code) => {
    const failure = errnoError(code);
    const rename = onceScripted(failure);

    const error = await rename.run('win32').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RenameStillLockedError);
    expect(error).toMatchObject({ from: FROM, to: TO, attempts: 1, cause: failure });
    expect(rename.attempts).toHaveLength(1);
  });

  it.each(['ENOENT', 'EIO'])('rethrows %s on Windows as it is', async (code) => {
    const failure = errnoError(code);

    await expect(onceScripted(failure).run('win32')).rejects.toBe(failure);
  });

  it('rethrows EPERM off Windows as it is, since there it means a permission failure', async () => {
    const failure = errnoError('EPERM');

    await expect(onceScripted(failure).run('linux')).rejects.toBe(failure);
  });
});
