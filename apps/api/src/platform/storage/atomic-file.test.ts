import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PLAIN_FILE_NAME_MAX_LENGTH } from '@immersion/contracts/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeFileAtomically } from './atomic-file.js';
import { isAtomicWriteTempName } from './atomic-write-temp-name.js';

describe('writeFileAtomically', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-atomic-file-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { force: true, recursive: true });
  });

  it.each([
    ['user-settings.json'],
    ['.llm-server.json'],
    ['Мой персонаж 🐉.json'],
  ])('writes %s through a temporary name that the startup reclaimer recognises', async (fileName) => {
    const rename = vi.spyOn(fs, 'rename');
    const filePath = path.join(root, fileName);

    await writeFileAtomically(filePath, 'content');

    expect(rename).toHaveBeenCalledOnce();
    const [tempPath, renamedTo] = rename.mock.calls[0] ?? [];
    expect(renamedTo).toBe(filePath);
    expect(path.dirname(String(tempPath))).toBe(root);
    expect(isAtomicWriteTempName(path.basename(String(tempPath)))).toBe(true);
    await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('content');
    await expect(fs.readdir(root)).resolves.toEqual([fileName]);
  });

  it('writes a file whose name is at the plain-file-name length limit, through a temporary name that still fits', async () => {
    const fileName = `${'a'.repeat(PLAIN_FILE_NAME_MAX_LENGTH - '.json'.length)}.json`;
    const rename = vi.spyOn(fs, 'rename');

    await writeFileAtomically(path.join(root, fileName), 'content');

    const tempName = path.basename(String(rename.mock.calls[0]?.[0]));
    expect(fileName).toHaveLength(PLAIN_FILE_NAME_MAX_LENGTH);
    expect(isAtomicWriteTempName(tempName)).toBe(true);
    expect(Buffer.byteLength(tempName)).toBeLessThanOrEqual(255);
    await expect(fs.readdir(root)).resolves.toEqual([fileName]);
  });

  it('rejects with the rename error and leaves neither the target nor the temporary file behind', async () => {
    const renameError = Object.assign(new Error('EPERM: rename'), { code: 'EPERM' });
    vi.spyOn(fs, 'rename').mockRejectedValue(renameError);

    await expect(writeFileAtomically(path.join(root, 'chat.jsonl'), 'content')).rejects.toBe(renameError);
    await expect(fs.readdir(root)).resolves.toEqual([]);
  });

  it('rejects with the write error, not the cleanup error, when the temporary file cannot be removed either', async () => {
    const writeError = Object.assign(new Error('ENOSPC: write'), { code: 'ENOSPC' });
    vi.spyOn(fs, 'writeFile').mockRejectedValue(writeError);
    vi.spyOn(fs, 'rm').mockRejectedValue(Object.assign(new Error('EBUSY: rm'), { code: 'EBUSY' }));

    await expect(writeFileAtomically(path.join(root, 'chat.jsonl'), 'content')).rejects.toBe(writeError);
  });
});
