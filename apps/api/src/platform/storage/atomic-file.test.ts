import type { FileHandle } from 'node:fs/promises';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PLAIN_FILE_NAME_MAX_LENGTH } from '@immersion/contracts/file-names';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInstantTimeouts } from '../../test-support/instant-timeouts.js';
import { writeDurableTempFile, writeFileAtomically } from './atomic-file.js';
import { isAtomicWriteTempName } from './atomic-write-temp-name.js';
import { RenameStillLockedError } from './rename-with-retry.js';

function spyOnTempFileHandles(onOpen: (handle: FileHandle) => void): void {
  const open = fs.open;
  vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
    const handle = await open(...args);

    if (args[1] === 'wx') {
      onOpen(handle);
    }

    return handle;
  });
}

function runAfterEachFailedRename(onFailure: () => Promise<void>): void {
  const rename = fs.rename;
  vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    try {
      await rename(from, to);
    } catch (error) {
      await onFailure();
      throw error;
    }
  });
}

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

  it('rejects with a rename error that is not a lock and leaves neither the target nor the temporary file behind', async () => {
    const renameError = Object.assign(new Error('ENOSPC: rename'), { code: 'ENOSPC' });
    const rename = vi.spyOn(fs, 'rename').mockRejectedValue(renameError);

    await expect(writeFileAtomically(path.join(root, 'chat.jsonl'), 'content')).rejects.toBe(renameError);
    expect(rename).toHaveBeenCalledOnce();
    await expect(fs.readdir(root)).resolves.toEqual([]);
  });

  it('rejects with the open error when the temporary file cannot be created, and leaves the target unchanged', async () => {
    const filePath = path.join(root, 'chat.jsonl');
    await fs.writeFile(filePath, 'old');
    const openError = Object.assign(new Error('EMFILE: open'), { code: 'EMFILE' });
    vi.spyOn(fs, 'open').mockRejectedValue(openError);
    const rename = vi.spyOn(fs, 'rename');

    await expect(writeFileAtomically(filePath, 'new')).rejects.toBe(openError);
    expect(rename).not.toHaveBeenCalled();
    await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('old');
    await expect(fs.readdir(root)).resolves.toEqual(['chat.jsonl']);
  });

  it('syncs the temporary file to disk before renaming it over the target', async () => {
    const steps: string[] = [];
    spyOnTempFileHandles((handle) => {
      const sync = handle.sync.bind(handle);
      vi.spyOn(handle, 'sync').mockImplementation(async () => {
        steps.push('sync');
        await sync();
      });
    });
    const rename = fs.rename;
    vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      steps.push('rename');
      await rename(from, to);
    });

    await writeFileAtomically(path.join(root, 'chat.jsonl'), 'content');

    expect(steps).toEqual(['sync', 'rename']);
  });

  it('removes the temporary file and rejects with the sync error when the content cannot be synced', async () => {
    const syncError = Object.assign(new Error('EIO: fsync'), { code: 'EIO' });
    const rename = vi.spyOn(fs, 'rename');
    spyOnTempFileHandles((handle) => {
      vi.spyOn(handle, 'sync').mockRejectedValue(syncError);
    });

    await expect(writeFileAtomically(path.join(root, 'chat.jsonl'), 'content')).rejects.toBe(syncError);
    expect(rename).not.toHaveBeenCalled();
    await expect(fs.readdir(root)).resolves.toEqual([]);
  });

  it('rejects with the write error, not the cleanup error, when the temporary file cannot be removed either', async () => {
    const writeError = Object.assign(new Error('ENOSPC: write'), { code: 'ENOSPC' });
    spyOnTempFileHandles((handle) => {
      vi.spyOn(handle, 'writeFile').mockRejectedValue(writeError);
    });
    vi.spyOn(fs, 'rm').mockRejectedValue(Object.assign(new Error('EBUSY: rm'), { code: 'EBUSY' }));

    await expect(writeFileAtomically(path.join(root, 'chat.jsonl'), 'content')).rejects.toBe(writeError);
  });

  it('keeps every write whole when two writers race on the same target', async () => {
    const filePath = path.join(root, 'Мой чат 🐉.jsonl');
    const first = 'a'.repeat(256 * 1024);
    const second = 'b'.repeat(128 * 1024);

    await Promise.all([writeFileAtomically(filePath, first), writeFileAtomically(filePath, second)]);

    expect([first, second]).toContain(await fs.readFile(filePath, 'utf8'));
    await expect(fs.readdir(root)).resolves.toEqual(['Мой чат 🐉.jsonl']);
  });

  it.runIf(process.platform === 'win32')(
    'on Windows a folder opens for reading but refuses fsync with EPERM, so a rename cannot be made durable there',
    async () => {
      const handle = await fs.open(root, 'r');

      try {
        await expect(handle.sync()).rejects.toMatchObject({ code: 'EPERM' });
      } finally {
        await handle.close();
      }
    },
  );

  describe('a target that another handle holds open', () => {
    const fileName = 'Мой чат 🐉.jsonl';
    let heldHandle: FileHandle | null = null;

    async function holdOpen(filePath: string): Promise<void> {
      heldHandle = await fs.open(filePath, 'r');
    }

    async function releaseHeldHandle(): Promise<void> {
      await heldHandle?.close();
      heldHandle = null;
    }

    afterEach(async () => {
      await releaseHeldHandle();
    });

    it.runIf(process.platform === 'win32')(
      'on Windows a rename over a file that another handle holds open fails with EPERM',
      async () => {
        const filePath = path.join(root, fileName);
        const sourcePath = path.join(root, 'source.tmp');
        await fs.writeFile(filePath, 'old');
        await fs.writeFile(sourcePath, 'new');
        await holdOpen(filePath);

        await expect(fs.rename(sourcePath, filePath)).rejects.toMatchObject({ code: 'EPERM', syscall: 'rename' });

        await releaseHeldHandle();
        await fs.rename(sourcePath, filePath);
        await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('new');
      },
    );

    it.skipIf(process.platform === 'win32')(
      'off Windows a rename over a file that another handle holds open succeeds at once',
      async () => {
        const filePath = path.join(root, fileName);
        const sourcePath = path.join(root, 'source.tmp');
        await fs.writeFile(filePath, 'old');
        await fs.writeFile(sourcePath, 'new');
        await holdOpen(filePath);

        await fs.rename(sourcePath, filePath);

        await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('new');
      },
    );

    it('replaces the file once the other handle closes, retrying the rename on Windows', async () => {
      const filePath = path.join(root, fileName);
      await fs.writeFile(filePath, 'old');
      await holdOpen(filePath);
      const waits = useInstantTimeouts();
      runAfterEachFailedRename(releaseHeldHandle);

      await writeFileAtomically(filePath, 'new');

      expect(waits).toEqual(process.platform === 'win32' ? [50] : []);
      await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('new');
      await expect(fs.readdir(root)).resolves.toEqual([fileName]);
    });

    it.runIf(process.platform === 'win32')(
      'on Windows gives up with RenameStillLockedError and removes its temporary file when the handle stays open',
      async () => {
        const filePath = path.join(root, fileName);
        await fs.writeFile(filePath, 'old');
        await holdOpen(filePath);
        const waits = useInstantTimeouts();

        const error = await writeFileAtomically(filePath, 'new').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(RenameStillLockedError);
        expect(error).toMatchObject({ to: filePath, attempts: 6, cause: { code: 'EPERM' } });
        expect(waits).toEqual([50, 100, 200, 400, 800]);
        await expect(fs.readdir(root)).resolves.toEqual([fileName]);
        await releaseHeldHandle();
        await expect(fs.readFile(filePath, 'utf8')).resolves.toBe('old');
      },
    );
  });
});

describe('writeDurableTempFile', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-durable-temp-file-'));
  });

  afterEach(async () => {
    await fs.rm(root, { force: true, recursive: true });
  });

  it('writes the whole content to a temporary file beside the target and leaves the target alone', async () => {
    const targetPath = path.join(root, 'Мой персонаж 🐉.json');
    await fs.writeFile(targetPath, 'old');

    const tempPath = await writeDurableTempFile(targetPath, 'new content');

    expect(path.dirname(tempPath)).toBe(root);
    expect(isAtomicWriteTempName(path.basename(tempPath))).toBe(true);
    await expect(fs.readFile(tempPath, 'utf8')).resolves.toBe('new content');
    await expect(fs.readFile(targetPath, 'utf8')).resolves.toBe('old');
  });
});
