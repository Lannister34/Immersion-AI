import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { LorebookFields, LorebookStore } from '../application/lorebook-store.js';
import { createFileLorebookStore } from './file-lorebook-store.js';

const SAVED_AT = '2026-12-25T10:00:00.000Z';
const EDITED: LorebookFields = {
  entries: [{ content: 'Маяк погас.', enabled: true, keys: ['маяк'], priority: 5 }],
  name: 'Порт',
  tags: ['море'],
};

describe('createFileLorebookStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const filePath = (fileName: string): string => path.join(dataRoot(), fileName);
  const createStore = (): LorebookStore =>
    createFileLorebookStore({
      clock: createManualClock({ start: new Date(SAVED_AT) }),
      directory: dataRoot(),
      logger: createCapturingLogger().logger,
      writeQueue: createKeyedSerialQueue(),
    });

  it('list and detail report the same lorebook, with the stored update time and the entries it can read', async () => {
    await fs.writeFile(
      filePath('Порт.json'),
      JSON.stringify({
        entries: { 0: { content: 'Город у моря.', key: ['порт', ' '], uid: 0 }, 1: null, 2: 'не запись' },
        updatedAt: '2026-06-01T00:00:00.000+03:00',
      }),
      'utf8',
    );
    const store = createStore();

    const detail = await store.read('Порт.json');

    expect(detail).toEqual({
      createdAt: null,
      entries: [{ content: 'Город у моря.', enabled: true, keys: ['порт'], priority: 0 }],
      id: 'Порт.json',
      name: 'Порт',
      tags: [],
      updatedAt: '2026-06-01T00:00:00.000+03:00',
    });
    expect(await store.list()).toEqual([detail]);
  });

  it.each([null, 7, 'Город у моря.'])('entries stored as %j read as no entries', async (entries) => {
    await fs.writeFile(filePath('Порт.json'), JSON.stringify({ entries, name: 'Порт' }), 'utf8');

    expect(await createStore().list()).toEqual([expect.objectContaining({ entries: [], name: 'Порт' })]);
  });

  it('reading never rewrites the stored file', async () => {
    const text = '{"entries":{"0":{"uid":0,"key":["порт"],"disable":true}},"extensions":{"тема":"море"}}';
    await fs.writeFile(filePath('Порт.json'), text, 'utf8');
    const store = createStore();

    await store.list();
    await store.read('Порт.json');

    expect(await fs.readFile(filePath('Порт.json'), 'utf8')).toBe(text);
  });

  it('a save keeps the SillyTavern top-level fields the editor does not know', async () => {
    const unknownFields = {
      description: 'Описание мира \u{1F409}',
      extensions: { regex: ['\\d+'], вложенное: { пусто: null } },
      originalData: { entries: [{ id: 1, comment: 'исходная запись' }] },
      recursive_scanning: false,
      scan_depth: 50,
    };
    await fs.writeFile(
      filePath('Порт.json'),
      JSON.stringify({ ...unknownFields, createdAt: '2026-01-01T00:00:00+03:00', entries: {}, name: 'Старое имя' }),
      'utf8',
    );

    await createStore().replace('Порт.json', EDITED);

    expect(JSON.parse(await fs.readFile(filePath('Порт.json'), 'utf8'))).toEqual({
      ...unknownFields,
      ...EDITED,
      createdAt: '2026-01-01T00:00:00+03:00',
      updatedAt: SAVED_AT,
    });
  });

  it('a file starting with a byte order mark is read', async () => {
    await fs.writeFile(filePath('Порт.json'), `\u{FEFF}${JSON.stringify({ entries: [], name: 'Гавань' })}`, 'utf8');

    expect(await createStore().read('Порт.json')).toMatchObject({ name: 'Гавань' });
  });
});
