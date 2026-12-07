import type { PathLike, StatOptions } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { buildCharacterCardPng } from '../../../test-support/character-card-png.js';
import { failFileStatOf } from '../../../test-support/failing-file-stat.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { createFileCharacterStore } from './file-character-store.js';

describe('createFileCharacterStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'персонажи');

  beforeEach(async () => {
    await fs.mkdir(directory());
  });

  it('reads the image beside a card, and none for a card without one, without logging', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.webp'), 'image');
    const logs = createCapturingLogger();
    const store = createFileCharacterStore({ directory: directory(), logger: logs.logger });

    expect((await store.readCharacterAvatar('Ирис.json'))?.toString()).toBe('image');
    expect(await store.readCharacterAvatar('Без картинки.json')).toBeNull();
    expect(logs.lines).toEqual([]);
  });

  it('skips an avatar it cannot read and logs why to the logger it was given', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.png'), 'image');
    failFileStatOf('Ирис.png', 'EPERM');
    const logs = createCapturingLogger();
    const store = createFileCharacterStore({ directory: directory(), logger: logs.logger });

    expect(await store.readCharacterAvatar('Ирис.json')).toBeNull();
    expect(logs.lines).toEqual([expect.objectContaining({ characterId: 'Ирис.json', level: 'warn' })]);
  });

  it('stamps a saved card with the time it was given and keeps its first creation time', async () => {
    const store = createFileCharacterStore({ directory: directory(), logger: createCapturingLogger().logger });
    const fields = {
      description: '',
      exampleDialogue: '',
      firstMessage: 'Привет.',
      name: 'Ирис',
      personality: '',
      scenario: '',
      systemPrompt: '',
      tags: [],
    };

    const created = await store.createCharacter(fields, '2026-11-01T10:00:00.000Z');
    const updated = await store.writeCharacter(created.id, { ...fields, name: 'Ирис II' }, '2026-11-02T10:00:00.000Z');

    expect(updated).toMatchObject({
      createdAt: '2026-11-01T10:00:00.000Z',
      name: 'Ирис II',
      updatedAt: '2026-11-02T10:00:00.000Z',
    });
    expect(await store.readCharacterDetail(created.id)).toMatchObject({ updatedAt: '2026-11-02T10:00:00.000Z' });
  });

  it('never gives a new card the name of an image that is already there', async () => {
    await fs.writeFile(path.join(directory(), 'Ирис.webp'), 'someone else');
    const store = createFileCharacterStore({ directory: directory(), logger: createCapturingLogger().logger });

    const created = await store.createCharacter(
      {
        description: '',
        exampleDialogue: '',
        firstMessage: '',
        name: 'Ирис',
        personality: '',
        scenario: '',
        systemPrompt: '',
        tags: [],
      },
      '2026-11-01T10:00:00.000Z',
    );

    expect(created.id).toMatch(/^Ирис-[0-9a-f]{8}\.json$/u);
    expect(created.avatarUrl).toBeNull();
  });

  it('lists the card another writer claimed between the check and the claim, without replacing it', async () => {
    const theirs = `${JSON.stringify({ description: 'Чужая запись', name: 'Ирис' }, null, 2)}\n`;
    await fs.writeFile(
      path.join(directory(), 'Ирис.png'),
      buildCharacterCardPng({ data: { description: 'Из картинки', name: 'Ирис' }, spec: 'chara_card_v2' }),
    );
    await fs.writeFile(path.join(directory(), 'Ирис.json'), theirs, 'utf8');
    vi.spyOn(fs, 'readdir').mockResolvedValueOnce(['Ирис.png'] as unknown as Awaited<ReturnType<typeof fs.readdir>>);
    const realStat = fs.stat;
    let cardChecked = false;
    vi.spyOn(fs, 'stat').mockImplementation(((target: PathLike, options?: StatOptions) => {
      if (cardChecked || path.basename(String(target)) !== 'Ирис.json') return realStat(target, options);
      cardChecked = true;
      return Promise.reject(Object.assign(new Error('ENOENT: stat'), { code: 'ENOENT' }));
    }) as typeof fs.stat);
    const store = createFileCharacterStore({ directory: directory(), logger: createCapturingLogger().logger });

    expect((await store.listCharacters()).map((summary) => summary.id)).toEqual(['Ирис.json']);
    await expect(fs.readFile(path.join(directory(), 'Ирис.json'), 'utf8')).resolves.toBe(theirs);
    expect((await fs.readdir(directory())).sort()).toEqual(['Ирис.json', 'Ирис.png'].sort());
  });

  it('skips a legacy image without reading it when its card name cannot be checked, and logs why', async () => {
    await fs.writeFile(
      path.join(directory(), 'Ирис.png'),
      buildCharacterCardPng({ data: { name: 'Ирис' }, spec: 'chara_card_v2' }),
    );
    failFileStatOf('Ирис.json', 'EACCES');
    const readFile = vi.spyOn(fs, 'readFile');
    const logs = createCapturingLogger();
    const store = createFileCharacterStore({ directory: directory(), logger: logs.logger });

    expect(await store.listCharacters()).toEqual([]);
    expect(readFile).not.toHaveBeenCalled();
    expect(await fs.readdir(directory())).toEqual(['Ирис.png']);
    expect(logs.lines).toEqual([
      expect.objectContaining({ level: 'warn', path: path.join(path.resolve(directory()), 'Ирис.json') }),
    ]);
  });
});
