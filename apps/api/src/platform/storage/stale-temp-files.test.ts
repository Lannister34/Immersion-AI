import type { PathLike } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { reclaimStaleTempFiles } from './stale-temp-files.js';

const OLDER_THAN = new Date('2026-01-01T00:00:00.000Z');
const LONG_AGO = new Date('2025-12-31T23:00:00.000Z');
const RECENTLY = new Date('2026-01-01T00:05:00.000Z');
const UUID = '0f8e5b2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

function tempNameOf(base: string, pid = 1234): string {
  return `.${base}.${pid}.${UUID}.tmp`;
}

function errnoError(code: string, syscall: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${syscall}`), { code });
}

describe('reclaimStaleTempFiles', () => {
  let root = '';
  let outside = '';

  beforeEach(async () => {
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-stale-temp-'));
    root = path.join(scratch, 'data');
    outside = path.join(scratch, 'outside');
    await fs.mkdir(root);
    await fs.mkdir(outside);
  });

  afterEach(async () => {
    await fs.rm(path.dirname(root), { force: true, recursive: true });
  });

  async function seed(relativePath: string, modifiedAt: Date, base = root): Promise<string> {
    const filePath = path.join(base, relativePath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, 'partial write');
    await fs.utimes(filePath, modifiedAt, modifiedAt);

    return filePath;
  }

  async function exists(filePath: string): Promise<boolean> {
    return fs.access(filePath).then(
      () => true,
      () => false,
    );
  }

  it('removes old temporary files at the top level and in nested chat attachment folders, and logs each one', async () => {
    const topLevel = await seed(tempNameOf('user-settings.json'), LONG_AGO);
    const nested = await seed(path.join('chats', '_no_character_', 'x.files', tempNameOf('image.png')), LONG_AGO);
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 2,
      failed: 0,
    });

    expect(await exists(topLevel)).toBe(false);
    expect(await exists(nested)).toBe(false);
    expect(lines.filter((line) => line.msg === 'Removed a stale temporary file').map((line) => line.path)).toEqual(
      expect.arrayContaining([topLevel, nested]),
    );
  });

  it('removes a temporary file whose name and folder are not ASCII', async () => {
    const filePath = await seed(path.join('персонажи', 'чат 🐉.files', tempNameOf('картинка 1.png')), LONG_AGO);
    const { logger } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 1,
      failed: 0,
    });
    expect(await exists(filePath)).toBe(false);
  });

  it('judges a file by its age alone, even when its pid is the pid of this live process', async () => {
    const filePath = await seed(tempNameOf('chat.jsonl', process.pid), LONG_AGO);
    const { logger } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 1,
      failed: 0,
    });
    expect(await exists(filePath)).toBe(false);
  });

  it('keeps a temporary file modified at or after the limit, which may belong to a write in progress', async () => {
    const atLimit = await seed(tempNameOf('at-limit.json'), OLDER_THAN);
    const recent = await seed(tempNameOf('recent.json'), RECENTLY);
    const { logger } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 0,
    });
    expect(await exists(atLimit)).toBe(true);
    expect(await exists(recent)).toBe(true);
  });

  it('keeps old files whose names only come close to the temporary-file pattern', async () => {
    const nearMisses = [
      '.gitkeep',
      'notes.tmp',
      'x.tmp',
      `settings.json.1234.${UUID}.tmp`,
      `..1234.${UUID}.tmp`,
      `.non-numeric-pid.json.abc.${UUID}.tmp`,
      `.leading-zero-pid.json.01234.${UUID}.tmp`,
      `.upper-case-uuid.json.1234.${UUID.toUpperCase()}.tmp`,
      `.short-uuid.json.1234.${UUID.slice(0, -1)}.tmp`,
      `.no-extension.json.1234.${UUID}`,
      `.backup.json.1234.${UUID}.tmp.bak`,
      `.другое.json.1234.${UUID}.tmp.old`,
    ];
    const paths = await Promise.all(nearMisses.map((name) => seed(path.join('chats', name), LONG_AGO)));
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 0,
    });
    await expect(Promise.all(paths.map(exists))).resolves.toEqual(paths.map(() => true));
    expect(lines).toEqual([]);
  });

  it('keeps a folder named like a temporary file and still looks inside it', async () => {
    const folder = path.join(root, tempNameOf('folder.json'));
    await fs.mkdir(folder);
    await fs.utimes(folder, LONG_AGO, LONG_AGO);
    const inside = await seed(path.join(tempNameOf('folder.json'), tempNameOf('inside.json')), LONG_AGO);
    const { logger } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 1,
      failed: 0,
    });
    expect(await exists(folder)).toBe(true);
    expect(await exists(inside)).toBe(false);
  });

  it('never follows a link out of the root', async () => {
    const beyond = await seed(tempNameOf('beyond.json'), LONG_AGO, outside);
    await fs.symlink(outside, path.join(root, 'linked'), 'junction');
    const { logger } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 0,
    });
    expect(await exists(beyond)).toBe(true);
  });

  it('skips a temporary file that disappears between the listing and the age check', async () => {
    const vanishing = await seed(tempNameOf('vanishing.json'), LONG_AGO);
    const realLstat = fs.lstat;
    vi.spyOn(fs, 'lstat').mockImplementation((async (target: PathLike) => {
      if (String(target) === vanishing) {
        await fs.unlink(vanishing);
      }

      return realLstat(target);
    }) as typeof fs.lstat);
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 0,
    });
    expect(lines).toEqual([]);
  });

  it('counts nothing for a temporary file another sweep removes first', async () => {
    const contested = await seed(tempNameOf('contested.json'), LONG_AGO);
    const realUnlink = fs.unlink;
    vi.spyOn(fs, 'unlink').mockImplementation(async (target) => {
      await realUnlink(target);

      return realUnlink(target);
    });
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 0,
    });
    expect(await exists(contested)).toBe(false);
    expect(lines).toEqual([]);
  });

  it('logs and counts a temporary file it cannot remove, and goes on with the rest', async () => {
    const locked = await seed(tempNameOf('locked.json'), LONG_AGO);
    const free = await seed(path.join('chats', tempNameOf('free.json')), LONG_AGO);
    const realUnlink = fs.unlink;
    vi.spyOn(fs, 'unlink').mockImplementation(async (target) =>
      String(target) === locked ? Promise.reject(errnoError('EBUSY', 'unlink')) : realUnlink(target),
    );
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 1,
      failed: 1,
    });
    expect(await exists(locked)).toBe(true);
    expect(await exists(free)).toBe(false);
    expect(lines).toContainEqual(
      expect.objectContaining({ level: 'warn', msg: 'Failed to reclaim a temporary file', path: locked }),
    );
  });

  it('logs and counts a folder it cannot read, and still sweeps the folders beside it', async () => {
    const unreadable = path.join(root, 'chats', 'unreadable.files');
    const hidden = await seed(path.join('chats', 'unreadable.files', tempNameOf('hidden.png')), LONG_AGO);
    const reachable = await seed(path.join('chats', 'readable.files', tempNameOf('reachable.png')), LONG_AGO);
    const realReaddir = fs.readdir;
    vi.spyOn(fs, 'readdir').mockImplementation(((target: PathLike, options?: unknown) =>
      String(target) === unreadable
        ? Promise.reject(errnoError('EACCES', 'scandir'))
        : realReaddir(target, options as { withFileTypes: true })) as typeof fs.readdir);
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 1,
      failed: 1,
    });
    expect(await exists(hidden)).toBe(true);
    expect(await exists(reachable)).toBe(false);
    expect(lines).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        msg: 'Failed to read a folder while looking for stale temporary files',
        path: unreadable,
      }),
    );
  });

  it('logs and counts a root it cannot read', async () => {
    vi.spyOn(fs, 'readdir').mockRejectedValue(errnoError('EACCES', 'scandir'));
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(root, { olderThan: OLDER_THAN, logger })).resolves.toEqual({
      removed: 0,
      failed: 1,
    });
    expect(lines).toContainEqual(expect.objectContaining({ level: 'warn', path: root }));
  });

  it('finds nothing when the root does not exist', async () => {
    const { logger, lines } = createCapturingLogger();

    await expect(reclaimStaleTempFiles(path.join(root, 'missing'), { olderThan: OLDER_THAN, logger })).resolves.toEqual(
      { removed: 0, failed: 0 },
    );
    expect(lines).toEqual([]);
  });
});
