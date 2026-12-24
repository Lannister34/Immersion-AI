import fs from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';

import { linkDirectory, type SkippableTest } from './link-directory.js';

function symlinkFailure(code: string): Error {
  return Object.assign(new Error(`${code}: symlink`), { code });
}

describe('linkDirectory', () => {
  it('creates a junction and lets the test run when linking works', async () => {
    const symlink = vi.spyOn(fs, 'symlink').mockResolvedValue();
    const skip = vi.fn<SkippableTest['skip']>();

    await linkDirectory({ skip }, 'Модели', 'Ссылка');

    expect(symlink).toHaveBeenCalledExactlyOnceWith('Модели', 'Ссылка', 'junction');
    expect(skip).not.toHaveBeenCalled();
  });

  it.each([
    'EACCES',
    'EINVAL',
    'ENOSYS',
    'ENOTSUP',
    'EPERM',
    'UNKNOWN',
  ])('skips the test with the reason when the platform cannot link: %s', async (code) => {
    vi.spyOn(fs, 'symlink').mockRejectedValue(symlinkFailure(code));
    const skip = vi.fn<SkippableTest['skip']>();

    await linkDirectory({ skip }, 'Модели', 'Ссылка');

    expect(skip).toHaveBeenCalledExactlyOnceWith(
      `this platform cannot create a directory link in the temporary folder: ${code}`,
    );
  });

  it.each([
    ['a missing parent folder', symlinkFailure('ENOENT')],
    ['a link that already exists', symlinkFailure('EEXIST')],
    ['an error without a code', new Error('symlink')],
  ])('fails the test instead of skipping it on %s', async (_reason, failure) => {
    vi.spyOn(fs, 'symlink').mockRejectedValue(failure);
    const skip = vi.fn<SkippableTest['skip']>();

    await expect(linkDirectory({ skip }, 'Модели', 'Ссылка')).rejects.toBe(failure);
    expect(skip).not.toHaveBeenCalled();
  });
});
