import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { linkDirectory } from '../../../test-support/link-directory.js';
import { realDirectoryPath } from './real-directory-path.js';

describe('realDirectoryPath', () => {
  let root = '';
  let folder = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-real-directory-'));
    folder = path.join(root, 'Модели');
    await fs.mkdir(folder);
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  it('gives a link, a link to that link and their target one path', async (context) => {
    const link = path.join(root, 'Ссылка');
    const linkToLink = path.join(root, 'Ссылка на ссылку');
    await linkDirectory(context, folder, link);
    await linkDirectory(context, link, linkToLink);

    const realPath = await realDirectoryPath(folder);

    expect(realPath).toMatch(/Модели$/);
    await expect(realDirectoryPath(link)).resolves.toBe(realPath);
    await expect(realDirectoryPath(linkToLink)).resolves.toBe(realPath);
  });

  it('keeps two folders with the same content apart', async () => {
    const other = path.join(root, 'Модели 2');
    await fs.mkdir(other);

    expect(await realDirectoryPath(other)).not.toBe(await realDirectoryPath(folder));
  });

  it('reads a missing directory as null', async () => {
    await expect(realDirectoryPath(path.join(root, 'нет такой папки'))).resolves.toBeNull();
  });

  it('reads a link whose target is gone as null', async (context) => {
    const link = path.join(root, 'Ссылка');
    await linkDirectory(context, folder, link);
    await fs.rmdir(folder);

    await expect(realDirectoryPath(link)).resolves.toBeNull();
  });

  it('rejects with the file system error when an existing directory cannot be resolved', async () => {
    vi.spyOn(fs, 'realpath').mockRejectedValue(Object.assign(new Error('EACCES: realpath'), { code: 'EACCES' }));

    await expect(realDirectoryPath(folder)).rejects.toMatchObject({ code: 'EACCES' });
  });
});
