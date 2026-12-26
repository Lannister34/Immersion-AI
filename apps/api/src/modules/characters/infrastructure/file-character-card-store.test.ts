import type { PathLike, StatOptions } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { CHARACTER_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { type CapturingLogger, createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { buildCharacterCardPng } from '../../../test-support/character-card-png.js';
import { failFileStatOf, failHardLinkTo } from '../../../test-support/failing-file-operations.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { buildPng } from '../../../test-support/png-image.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { CharacterCardStore, CharacterFields } from '../application/character-card-store.js';
import { CharacterUnreadableError } from '../application/character-errors.js';
import { createFileCharacterCardStore } from './file-character-card-store.js';

const SAVED_AT = '2026-12-26T10:00:00.000Z';
const PNG_CHANGED_AT = new Date('2026-05-01T00:00:00.000Z');
const FIELDS: CharacterFields = {
  description: 'Ведьма с болот.',
  exampleDialogue: '{{char}}: Тише.',
  firstMessage: 'Привет.',
  name: 'Ирис',
  personality: 'Молчалива.',
  scenario: 'Болото ночью.',
  systemPrompt: 'Отвечай коротко.',
  tags: ['маг'],
};
const LEGACY_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.PNG'];

function cardImage(name: string, description = ''): Buffer {
  return buildCharacterCardPng({ data: { description, name }, spec: 'chara_card_v2' });
}

describe('createFileCharacterCardStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'персонажи');
  const filePath = (fileName: string): string => path.join(directory(), fileName);

  const createStore = (logs: CapturingLogger = createCapturingLogger()): CharacterCardStore =>
    createFileCharacterCardStore({
      clock: createManualClock({ start: new Date(SAVED_AT), stepMs: 1_000 }),
      directory: directory(),
      logger: logs.logger,
      writeQueue: createKeyedSerialQueue(),
    });

  async function seed(fileName: string, content: string | Buffer, changedAt: Date = PNG_CHANGED_AT): Promise<void> {
    await fs.writeFile(filePath(fileName), content);
    await fs.utimes(filePath(fileName), changedAt, changedAt);
  }

  async function storedFileNames(): Promise<string[]> {
    return (await fs.readdir(directory())).sort();
  }

  async function storedFiles(): Promise<unknown[]> {
    return Promise.all(
      (await storedFileNames()).map(async (name) => {
        const { mtimeMs } = await fs.stat(filePath(name));
        return [name, mtimeMs, (await fs.readFile(filePath(name))).toString('base64')];
      }),
    );
  }

  const idsOf = async (store: CharacterCardStore): Promise<string[]> => (await store.list()).map(({ id }) => id).sort();

  beforeEach(async () => {
    await fs.mkdir(directory());
  });

  it('stamps a card from the clock and keeps its first creation time on a save', async () => {
    const store = createStore();

    const created = await store.create(FIELDS);
    const updated = await store.update(created.id, () => ({ ...FIELDS, name: 'Ирис II' }));

    expect(created).toEqual({ ...FIELDS, createdAt: SAVED_AT, id: 'Ирис.json', updatedAt: SAVED_AT });
    expect(updated).toEqual({ ...created, name: 'Ирис II', updatedAt: '2026-12-26T10:00:01.000Z' });
    expect(await store.read(created.id)).toEqual(updated);
    expect(await store.list()).toEqual([updated]);
  });

  it('never gives a new card the name of an image that is already there', async () => {
    await seed('Ирис.webp', 'someone else');

    expect((await createStore().create(FIELDS)).id).toMatch(/^Ирис-[0-9a-f]{8}\.json$/u);
  });

  it('a save queued after a delete finds nothing and does not bring the card back', async () => {
    await seed('Ирис.json', JSON.stringify({ name: 'Ирис' }));
    const store = createStore();

    const [deleted, saved] = await Promise.all([store.delete('Ирис.json'), store.update('Ирис.json', () => FIELDS)]);

    expect([deleted, saved]).toEqual([true, null]);
    expect(await storedFileNames()).toEqual([]);
  });

  describe('stored fields', () => {
    it('a save keeps unknown fields and drops the camelCase names of old cards, so the saved text wins', async () => {
      const unknownFields = { extensions: { вложенное: { пусто: null } }, spec: 'chara_card_v2', talkativeness: 0 };
      await seed(
        'Ирис.json',
        JSON.stringify({
          ...unknownFields,
          createdAt: '2026-01-01T00:00:00+03:00',
          exampleDialogue: 'старый пример',
          firstMessage: 'старая фраза',
          name: 'Ирис',
          systemPrompt: 'старая инструкция',
        }),
      );
      const store = createStore();
      expect(await store.read('Ирис.json')).toMatchObject({
        exampleDialogue: 'старый пример',
        firstMessage: 'старая фраза',
        systemPrompt: 'старая инструкция',
      });

      await store.update('Ирис.json', () => ({ ...FIELDS, exampleDialogue: '' }));

      expect(JSON.parse(await fs.readFile(filePath('Ирис.json'), 'utf8'))).toEqual({
        ...unknownFields,
        createdAt: '2026-01-01T00:00:00+03:00',
        description: FIELDS.description,
        example_dialogue: '',
        first_message: FIELDS.firstMessage,
        name: 'Ирис',
        personality: FIELDS.personality,
        scenario: FIELDS.scenario,
        system_prompt: FIELDS.systemPrompt,
        tags: ['маг'],
        updatedAt: SAVED_AT,
      });
      expect(await store.read('Ирис.json')).toMatchObject({ ...FIELDS, exampleDialogue: '' });
    });

    it('fields of a wrong type read as absent, and one of them never hides a readable name for the same text', async () => {
      await seed(
        'Ирис.json',
        JSON.stringify({ description: 7, first_message: 'Привет.', firstMessage: {}, name: [], tags: { 0: 'маг' } }),
      );

      expect(await createStore().read('Ирис.json')).toEqual({
        createdAt: null,
        description: '',
        exampleDialogue: '',
        firstMessage: 'Привет.',
        id: 'Ирис.json',
        name: 'Ирис',
        personality: '',
        scenario: '',
        systemPrompt: '',
        tags: [],
        updatedAt: PNG_CHANGED_AT.toISOString(),
      });
    });

    it('a card starting with a byte order mark is listed under its name and saved', async () => {
      await seed('Ирис.json', `\u{FEFF}${JSON.stringify({ name: 'Ирис с болот' })}`);
      const store = createStore();

      expect(await store.list()).toEqual([expect.objectContaining({ name: 'Ирис с болот' })]);
      await store.update('Ирис.json', () => FIELDS);
      expect(await store.read('Ирис.json')).toMatchObject(FIELDS);
    });
  });

  describe('damaged cards', () => {
    it('are skipped with one warning each and refused to a read and a save, but still have an id', async () => {
      await seed('Обрыв.json', '{ "name": "секрет');
      await seed('Пустой.json', 'null');
      await seed('Целый.json', JSON.stringify({ name: 'Целый' }));
      const logs = createCapturingLogger();
      const store = createStore(logs);

      expect(await idsOf(store)).toEqual(['Целый.json']);
      expect(await idsOf(store)).toEqual(['Целый.json']);
      for (const id of ['Обрыв.json', 'Пустой.json']) {
        await expect(store.read(id)).rejects.toBeInstanceOf(CharacterUnreadableError);
        await expect(store.update(id, () => FIELDS)).rejects.toBeInstanceOf(CharacterUnreadableError);
        expect(await store.resolveId(id)).toBe(id);
      }

      expect(logs.lines.map(({ damage, fileName, level }) => [level, fileName, damage]).sort()).toEqual([
        ['warn', 'Обрыв.json', 'invalid_json'],
        ['warn', 'Пустой.json', 'not_an_object'],
      ]);
      expect(await fs.readFile(filePath('Обрыв.json'), 'utf8')).toBe('{ "name": "секрет');
    });

    it('are never replaced by the card inside an image of the same name', async () => {
      await seed('Ирис.json', '{ "name": "Ирис", "description": "Правка');
      await seed('Ирис.png', cardImage('Ирис'));
      const before = await storedFiles();
      const store = createStore();

      expect(await store.list()).toEqual([]);
      await expect(store.read('Ирис.png')).rejects.toBeInstanceOf(CharacterUnreadableError);
      await expect(store.update('Ирис.png', () => FIELDS)).rejects.toBeInstanceOf(CharacterUnreadableError);

      expect(await storedFiles()).toEqual(before);
    });
  });

  describe('ids of images from before the JSON cards', () => {
    it.each(LEGACY_IMAGE_EXTENSIONS)('an id ending in %s names the card for a read and a save', async (extension) => {
      await seed('Ирис v1.2.json', JSON.stringify({ name: 'Ирис' }));
      const store = createStore();
      const imageId = `Ирис v1.2${extension}`;

      expect(await store.resolveId(imageId)).toBe('Ирис v1.2.json');
      expect(await store.read(imageId)).toMatchObject({ id: 'Ирис v1.2.json', name: 'Ирис' });
      expect(await store.update(imageId, () => FIELDS)).toMatchObject({ id: 'Ирис v1.2.json' });
      expect(await storedFileNames()).toEqual(['Ирис v1.2.json']);
    });

    it.each([
      'Ирис.png',
      'Ирис.webp',
    ])('the first lookup by %s migrates that card and no other image', async (imageId) => {
      await seed('Ирис.png', cardImage('Ирис', 'Ведьма.'));
      await seed('Эмбер.png', cardImage('Эмбер'));

      expect(await createStore().read(imageId)).toMatchObject({ description: 'Ведьма.', id: 'Ирис.json' });
      expect(await storedFileNames()).toEqual(['Ирис.json', 'Ирис.png', 'Эмбер.png'].sort());
    });

    it('a lookup, a save and a delete by a card id migrate nothing', async () => {
      await seed('Ирис.json', JSON.stringify({ name: 'Ирис' }));
      await seed('Эмбер.png', cardImage('Эмбер'));
      const store = createStore();

      await store.read('Ирис.json');
      await store.update('Ирис.json', () => FIELDS);
      expect(await store.read('Эмбер.json')).toBeNull();
      expect(await store.update('Эмбер.json', () => FIELDS)).toBeNull();
      expect(await store.delete('Ирис.json')).toBe(true);

      expect(await storedFileNames()).toEqual(['Эмбер.png']);
    });

    it('concurrent first lookups by one id all find the one migrated card', async () => {
      await seed('Ирис.png', cardImage('Ирис'));
      const store = createStore();

      const ids = await Promise.all([1, 2, 3].map(async () => (await store.read('Ирис.png'))?.id));

      expect(ids).toEqual(['Ирис.json', 'Ирис.json', 'Ирис.json']);
      expect(await storedFileNames()).toEqual(['Ирис.json', 'Ирис.png']);
    });

    it('an id that names no card and no image with one finds nothing', async () => {
      await seed('Портрет.png', buildPng());
      const store = createStore();

      for (const id of ['Портрет.png', 'Нет.webp', 'Портрет', '', `${'a'.repeat(196)}.png`]) {
        expect(await store.resolveId(id)).toBeNull();
        expect(await store.read(id)).toBeNull();
        expect(await store.update(id, () => FIELDS)).toBeNull();
      }
      expect(await storedFileNames()).toEqual(['Портрет.png']);
    });

    it('an id that is not a plain file name finds nothing, even when a card has its last part as a name', async () => {
      await seed('Ирис.json', JSON.stringify({ name: 'Ирис' }));
      const store = createStore();

      for (const id of ['../персонажи/Ирис.json', '../персонажи/Ирис.png', 'Ирис.json:поток']) {
        expect(await store.resolveId(id)).toBeNull();
        expect(await store.read(id)).toBeNull();
      }
    });

    it.runIf(process.platform === 'win32')(
      'an image id finds the card whose file name differs only in letter case, and neither file is touched',
      async () => {
        await seed('alice.json', JSON.stringify({ description: 'Правка', name: 'Alice' }));
        await seed('Alice.png', cardImage('Alice', 'Из картинки'));
        const before = await storedFiles();
        const store = createStore();

        expect(await store.read('Alice.png')).toMatchObject({ description: 'Правка', name: 'Alice' });
        expect(await idsOf(store)).toEqual(['alice.json']);
        expect(await storedFiles()).toEqual(before);
      },
    );
  });

  describe('migration of legacy image cards', () => {
    it('a second run changes no file and logs nothing, whatever the folder holds', async () => {
      await seed('Ирис.png', cardImage('Ирис'));
      await seed('Портрет.png', buildPng());
      await seed('Не картинка.png', 'text');
      await seed('Сломанная.png', buildCharacterCardPng(null));
      await seed('Порченый.png', cardImage('Порченый'));
      await seed('Порченый.json', '{');
      await seed('alice.json', JSON.stringify({ name: 'Alice' }));
      await seed('ALICE.webp', 'image');
      const logs = createCapturingLogger();
      const store = createStore(logs);

      const first = await store.list();
      const [files, logged] = [await storedFiles(), logs.lines.length];

      expect(first.map(({ id }) => id).sort()).toEqual(['alice.json', 'Ирис.json'].sort());
      expect(await store.list()).toEqual(first);
      expect(await createStore().list()).toEqual(first);
      expect(await storedFiles()).toEqual(files);
      expect(logs.lines).toHaveLength(logged);
    });

    it('a card longer than the save limits is migrated and read whole, dated by its image', async () => {
      const description = 'я'.repeat(CHARACTER_FIELD_MAX_LENGTH.description + 1);
      await seed('Ирис.png', cardImage('Ирис', description));

      expect(await createStore().list()).toEqual([
        expect.objectContaining({
          createdAt: PNG_CHANGED_AT.toISOString(),
          description,
          updatedAt: PNG_CHANGED_AT.toISOString(),
        }),
      ]);
    });

    it('an image whose card is broken is warned about once, left alone and read again only after it changes', async () => {
      await seed('Ирис.png', buildCharacterCardPng(null));
      const logs = createCapturingLogger();
      const store = createStore(logs);
      const readFile = vi.spyOn(fs, 'readFile');

      expect(await store.list()).toEqual([]);
      expect(await store.list()).toEqual([]);
      expect(await store.read('Ирис.png')).toBeNull();
      expect(readFile).toHaveBeenCalledTimes(1);
      expect(logs.lines).toEqual([expect.objectContaining({ fileName: 'Ирис.png', level: 'warn' })]);
      expect(await storedFileNames()).toEqual(['Ирис.png']);

      await seed('Ирис.png', cardImage('Ирис'), new Date('2026-05-02T00:00:00.000Z'));
      expect(await idsOf(store)).toEqual(['Ирис.json']);
    });

    it('an image that cannot be opened is warned about once and migrated when it opens', async () => {
      await seed('Ирис.png', cardImage('Ирис'));
      const logs = createCapturingLogger();
      const store = createStore(logs);

      failFileStatOf('Ирис.png', 'EBUSY');
      expect(await store.list()).toEqual([]);
      expect(await store.list()).toEqual([]);
      expect(logs.lines).toEqual([expect.objectContaining({ fileName: 'Ирис.png', level: 'warn' })]);

      vi.restoreAllMocks();
      expect(await idsOf(store)).toEqual(['Ирис.json']);
    });

    it('an image whose card cannot be written is warned about once, hides no other card and is migrated later', async () => {
      await seed('Ирис.png', cardImage('Ирис'));
      await seed('Роза.png', cardImage('Роза'));
      await seed('Мак.json', JSON.stringify({ name: 'Мак' }));
      const logs = createCapturingLogger();
      const store = createStore(logs);

      failHardLinkTo('Ирис.json', 'ENOSPC');
      expect(await idsOf(store)).toEqual(['Мак.json', 'Роза.json']);
      expect(await idsOf(store)).toEqual(['Мак.json', 'Роза.json']);
      expect(logs.lines).toEqual([expect.objectContaining({ fileName: 'Ирис.png', level: 'warn' })]);
      await expect(store.read('Ирис.png')).rejects.toMatchObject({ code: 'ENOSPC' });
      expect(await storedFileNames()).toEqual(['Ирис.png', 'Мак.json', 'Роза.json', 'Роза.png']);

      vi.restoreAllMocks();
      expect(await idsOf(store)).toEqual(['Ирис.json', 'Мак.json', 'Роза.json']);
    });

    describe('a card that could not be written is reported again', () => {
      const openStoreWithFailedCard = async () => {
        await seed('Ирис.png', cardImage('Ирис'));
        const logs = createCapturingLogger();
        const store = createStore(logs);
        failHardLinkTo('Ирис.json', 'ENOSPC');
        await store.list();
        return { logs, store };
      };
      const reportedCodes = (logs: CapturingLogger): unknown[] =>
        logs.lines.map(({ err }) => (err as { readonly code?: unknown }).code);

      it('when the cause changes', async () => {
        const { logs, store } = await openStoreWithFailedCard();

        vi.restoreAllMocks();
        failHardLinkTo('Ирис.json', 'EROFS');
        await store.list();

        expect(reportedCodes(logs)).toEqual(['ENOSPC', 'EROFS']);
      });

      it('when the image was removed and another one takes its name', async () => {
        const { logs, store } = await openStoreWithFailedCard();

        await fs.rm(filePath('Ирис.png'));
        await store.list();
        await seed('Ирис.png', cardImage('Другая'));
        await store.list();

        expect(reportedCodes(logs)).toEqual(['ENOSPC', 'ENOSPC']);
      });

      it('when a lookup had migrated the image and its card is gone again', async () => {
        const { logs, store } = await openStoreWithFailedCard();

        vi.restoreAllMocks();
        expect(await store.read('Ирис.png')).toMatchObject({ name: 'Ирис' });
        await fs.rm(filePath('Ирис.json'));
        failHardLinkTo('Ирис.json', 'ENOSPC');
        await store.list();

        expect(reportedCodes(logs)).toEqual(['ENOSPC', 'ENOSPC']);
      });
    });

    it('lists the card another writer claimed between the check and the claim, without replacing it', async () => {
      const theirs = `${JSON.stringify({ description: 'Чужая запись', name: 'Ирис' }, null, 2)}\n`;
      await seed('Ирис.png', cardImage('Ирис', 'Из картинки'));
      await seed('Ирис.json', theirs);
      vi.spyOn(fs, 'readdir').mockResolvedValueOnce(['Ирис.png'] as unknown as Awaited<ReturnType<typeof fs.readdir>>);
      const realStat = fs.stat;
      let cardChecked = false;
      vi.spyOn(fs, 'stat').mockImplementation(((target: PathLike, options?: StatOptions) => {
        if (cardChecked || path.basename(String(target)) !== 'Ирис.json') return realStat(target, options);
        cardChecked = true;
        return Promise.reject(Object.assign(new Error('ENOENT: stat'), { code: 'ENOENT' }));
      }) as typeof fs.stat);

      expect(await idsOf(createStore())).toEqual(['Ирис.json']);
      expect(await fs.readFile(filePath('Ирис.json'), 'utf8')).toBe(theirs);
      expect(await storedFileNames()).toEqual(['Ирис.json', 'Ирис.png']);
    });

    it('skips an image without reading it when its card name cannot be checked, and says so once', async () => {
      await seed('Ирис.png', cardImage('Ирис'));
      failFileStatOf('Ирис.json', 'EACCES');
      const readFile = vi.spyOn(fs, 'readFile');
      const logs = createCapturingLogger();
      const store = createStore(logs);

      expect(await store.list()).toEqual([]);
      expect(await store.list()).toEqual([]);
      expect(readFile).not.toHaveBeenCalled();
      expect(await storedFileNames()).toEqual(['Ирис.png']);
      expect(logs.lines).toEqual([expect.objectContaining({ fileName: 'Ирис.json', level: 'warn' })]);
    });
  });
});
