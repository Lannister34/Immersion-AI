import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { failFileStatOf } from '../../../test-support/failing-file-stat.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createFileCharacterAvatarStore } from './file-character-avatar-store.js';

describe('createFileCharacterAvatarStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'персонажи');

  beforeEach(async () => {
    await fs.mkdir(directory());
  });

  it('reads the image beside a card, and none for a card without one, without logging', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.webp'), 'image');
    const logs = createCapturingLogger();
    const store = createFileCharacterAvatarStore({ directory: directory(), logger: logs.logger });

    expect((await store.read('Ирис.json'))?.toString()).toBe('image');
    expect(await store.read('Без картинки.json')).toBeNull();
    expect(logs.lines).toEqual([]);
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
    expect(await store.versionOf('Без картинки.json')).toBeNull();
  });
});
