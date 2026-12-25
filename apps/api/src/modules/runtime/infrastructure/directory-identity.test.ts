import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { linkDirectory } from '../../../test-support/link-directory.js';
import { filePathIdentity } from '../domain/file-path-identity.js';
import { directoryIdentity } from './directory-identity.js';

describe('directoryIdentity', () => {
  let root = '';
  let folder = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-directory-identity-'));
    folder = path.join(root, 'Модели');
    await fs.mkdir(folder);
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  async function identify(directory: string, platform: NodeJS.Platform = process.platform) {
    const errors: unknown[] = [];
    const identity = await directoryIdentity(directory, platform, (error) => errors.push(error));

    return { errors, identity };
  }

  it('gives a folder and a link to it one identity, and another folder its own', async (context) => {
    const other = path.join(root, 'Модели 2');
    const link = path.join(root, 'Ссылка');
    await fs.mkdir(other);
    await linkDirectory(context, folder, link);

    const expected = await identify(folder);

    expect(expected.errors).toEqual([]);
    expect(await identify(link)).toEqual(expected);
    expect((await identify(other)).identity).not.toBe(expected.identity);
  });

  it('keys a missing directory by its path, case-insensitively only on Windows', async () => {
    const missing = path.join(root, 'Нет такой папки');
    const respelled = path.join(root, 'НЕТ ТАКОЙ ПАПКИ');

    expect(await identify(missing, 'win32')).toEqual({ ...(await identify(respelled, 'win32')), errors: [] });
    expect((await identify(missing, 'linux')).identity).not.toBe((await identify(respelled, 'linux')).identity);
  });

  it('keeps an unresolved directory with a parent segment apart from the one it collapses to, off Windows', async () => {
    const throughLink = '/нет такого диска/ссылка/../модели';
    const collapsed = '/нет такого диска/модели';

    expect(await identify(throughLink, 'linux')).toEqual({ errors: [], identity: throughLink });
    expect((await identify(collapsed, 'linux')).identity).not.toBe(throughLink);
    expect(await identify(throughLink, 'win32')).toEqual(await identify(collapsed, 'win32'));
  });

  it('keys a directory the file system refuses to resolve by its path and reports the error', async () => {
    const refusal = Object.assign(new Error('EACCES: realpath'), { code: 'EACCES' });
    vi.spyOn(fs, 'realpath').mockRejectedValue(refusal);

    const { errors, identity } = await identify(folder);

    expect(errors).toEqual([refusal]);
    expect(identity).toBe(filePathIdentity(folder, process.platform));
    expect(identity).not.toBe((await identify(path.join(root, 'Другая'))).identity);
  });
});
