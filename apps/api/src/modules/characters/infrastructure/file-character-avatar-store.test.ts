import fs from 'node:fs/promises';
import path from 'node:path';

import { CharacterAvatarQuerySchema } from '@immersion/contracts/characters';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { failAtomicWriteTo, failFileRemovalOf, failFileStatOf } from '../../../test-support/failing-file-operations.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createFileCharacterAvatarStore } from './file-character-avatar-store.js';

function changedOnDay(day: number): Date {
  return new Date(Date.UTC(2025, 0, day));
}

describe('createFileCharacterAvatarStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'персонажи');

  async function storeImage(fileName: string, content: string, changedAt: Date): Promise<void> {
    const imagePath = path.join(directory(), fileName);
    await fs.writeFile(imagePath, content);
    await fs.utimes(imagePath, changedAt, changedAt);
  }

  beforeEach(async () => {
    await fs.mkdir(directory());
  });

  it('reads the image beside a card, and none for a card without one, without logging', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.webp'), 'image');
    const logs = createCapturingLogger();
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: logs.logger });

    expect((await store.read('Ирис.json'))?.bytes.toString()).toBe('image');
    expect(await store.read('Без картинки.json')).toBeNull();
    expect(logs.lines).toEqual([]);
  });

  it('serves and lists the newest of several images beside one card, whatever its format', async () => {
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });
    const extensions = ['.png', '.webp', '.jpg', '.jpeg'];

    for (const [index, extension] of extensions.entries()) {
      await storeImage(`Ирис${extension}`, extension, changedOnDay(index + 1));

      const version = changedOnDay(index + 1).getTime();
      expect(await store.read('Ирис.json')).toEqual({ bytes: Buffer.from(extension), version });
      expect(await store.versionOf('Ирис.json')).toBe(version);
      expect(await store.versionsOf(['Ирис.json'])).toEqual(new Map([['Ирис.json', version]]));
    }
  });

  it('serves the first of png, jpg, jpeg and webp among images changed at the same moment', async () => {
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    for (const extension of ['.webp', '.jpeg', '.jpg', '.png']) {
      await storeImage(`Ирис${extension}`, extension, changedOnDay(1));
      expect((await store.read('Ирис.json'))?.bytes.toString()).toBe(extension);
    }
  });

  it('gives the versions of many cards from one directory listing, touching only the images that exist', async () => {
    await storeImage('Ирис.webp', 'image', changedOnDay(1));
    await storeImage('Эмбер.png', 'image', changedOnDay(2));
    await storeImage('Чужая.png', 'image', changedOnDay(3));
    await fs.mkdir(path.join(directory(), 'Папка.png'));
    const readdir = vi.spyOn(fs, 'readdir');
    const stat = vi.spyOn(fs, 'stat');
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    const versions = await store.versionsOf(['Ирис.json', 'Эмбер.json', 'Папка.json', 'Без картинки.json']);

    expect(versions).toEqual(
      new Map([
        ['Ирис.json', changedOnDay(1).getTime()],
        ['Эмбер.json', changedOnDay(2).getTime()],
      ]),
    );
    expect(readdir).toHaveBeenCalledTimes(1);
    expect(stat).toHaveBeenCalledTimes(3);
  });

  it('lists the same avatar it serves when the image name differs from the card name only by letter case', async () => {
    await storeImage('Alice.PNG', 'image', changedOnDay(1));
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    const versions = await store.versionsOf(['alice.json']);

    expect(versions.get('alice.json') ?? null).toBe(await store.versionOf('alice.json'));
  });

  it('gives no versions, and no error, before the characters folder exists', async () => {
    await fs.rmdir(directory());
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    expect(await store.versionsOf(['Ирис.json'])).toEqual(new Map());
  });

  it('skips an avatar it cannot read and logs why to the logger it was given', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.png'), 'image');
    failFileStatOf('Ирис.png', 'EPERM');
    const logs = createCapturingLogger();
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: logs.logger });

    expect(await store.read('Ирис.json')).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ characterId: 'Ирис.json', level: 'warn' })]);
  });

  it('versions an avatar by the time its image changed, in whole milliseconds, and none without an image', async () => {
    const imagePath = path.join(directory(), 'Ирис.webp');
    await fs.writeFile(imagePath, 'image');
    await fs.utimes(imagePath, 1_793_527_200.5, 1_793_527_200.5);
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    expect(await store.versionOf('Ирис.json')).toBe(1_793_527_200_500);
    expect((await store.read('Ирис.json'))?.version).toBe(1_793_527_200_500);
    expect(await store.versionOf('Без картинки.json')).toBeNull();
  });

  it('versions an image dated before 1970 with a number the avatar URL can carry', async () => {
    const imagePath = path.join(directory(), 'Ирис.webp');
    await fs.writeFile(imagePath, 'image');
    const changedAt = new Date('1969-12-31T00:00:00.000Z');
    await fs.utimes(imagePath, changedAt, changedAt);
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    const version = await store.versionOf('Ирис.json');
    expect(CharacterAvatarQuerySchema.safeParse({ v: String(version) }).success).toBe(true);
    expect((await store.read('Ирис.json'))?.version).toBe(version);
  });

  it('keeps the old image when the new one cannot be written', async () => {
    await storeImage('Ирис.png', 'old', changedOnDay(1));
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });
    failAtomicWriteTo('Ирис.webp', 'ENOSPC');

    await expect(store.write('Ирис.json', Buffer.from('new'), '.webp')).rejects.toMatchObject({ code: 'ENOSPC' });

    expect(await fs.readdir(directory())).toEqual(['Ирис.png']);
    expect((await store.read('Ирис.json'))?.bytes.toString()).toBe('old');
  });

  it('serves the new image when the old one cannot be removed, and the next upload removes the leftover', async () => {
    await storeImage('Ирис.png', 'old', changedOnDay(1));
    const logs = createCapturingLogger();
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: logs.logger });
    failFileRemovalOf('Ирис.png', 'EPERM');

    await store.write('Ирис.json', Buffer.from('new'), '.webp');

    expect((await fs.readdir(directory())).sort()).toEqual(['Ирис.png', 'Ирис.webp']);
    expect((await store.read('Ирис.json'))?.bytes.toString()).toBe('new');
    expect(logs.lines).toEqual([
      expect.objectContaining({
        characterId: 'Ирис.json',
        level: 'warn',
        path: path.join(directory(), 'Ирис.png'),
      }),
    ]);

    vi.restoreAllMocks();
    await store.write('Ирис.json', Buffer.from('newer'), '.webp');

    expect(await fs.readdir(directory())).toEqual(['Ирис.webp']);
  });

  it('two concurrent uploads of different formats leave one avatar, never none', async () => {
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    await Promise.all([
      store.write('Ирис.json', Buffer.from('png'), '.png'),
      store.write('Ирис.json', Buffer.from('webp'), '.webp'),
    ]);

    expect(await fs.readdir(directory())).toEqual(['Ирис.webp']);
    expect((await store.read('Ирис.json'))?.bytes.toString()).toBe('webp');
  });

  it('serves the new image to a read that chose the old one just before it was replaced', async () => {
    await storeImage('Ирис.png', 'old', changedOnDay(1));
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });
    const realOpen = fs.open;
    vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      await store.write('Ирис.json', Buffer.from('new'), '.webp');
      return realOpen(...args);
    });

    expect((await store.read('Ирис.json'))?.bytes.toString()).toBe('new');
  });

  it('deletes every image beside a card, says whether there was one, and leaves other cards alone', async () => {
    await storeImage('Ирис.png', 'old', changedOnDay(1));
    await storeImage('Ирис.webp', 'new', changedOnDay(2));
    await storeImage('Ирис II.png', 'image', changedOnDay(1));
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: createCapturingLogger().logger });

    expect(await store.delete('Ирис.json')).toBe(true);
    expect(await store.delete('Ирис.json')).toBe(false);
    expect(await fs.readdir(directory())).toEqual(['Ирис II.png']);
  });
});
