import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createKeyedSerialQueue } from '../../../platform/concurrency/keyed-serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import type { ScenarioFields, ScenarioStore } from '../application/scenario-store.js';
import { createFileScenarioStore } from './file-scenario-store.js';

const SAVED_AT = '2026-12-26T10:00:00.000Z';
const EDITED: ScenarioFields = {
  concept: 'Туман над портом.',
  content: 'Маяк погас.',
  firstMessage: 'Кто здесь?',
  name: 'Порт',
  tags: ['море'],
};

describe('createFileScenarioStore', () => {
  const dataRoot = useTemporaryDataRoot();
  const filePath = (fileName: string): string => path.join(dataRoot(), fileName);
  const createStore = (): ScenarioStore =>
    createFileScenarioStore({
      clock: createManualClock({ start: new Date(SAVED_AT) }),
      directory: dataRoot(),
      logger: createCapturingLogger().logger,
      writeQueue: createKeyedSerialQueue(),
    });

  it('list and detail report the same scenario of the legacy app, without a greeting and with its stored times', async () => {
    await fs.writeFile(
      filePath('Порт.json'),
      JSON.stringify({
        concept: 'Туман над портом.',
        content: ' ',
        createdAt: '2026-05-01T00:00:00.000+03:00',
        tags: [' море ', '', 7, null],
        updatedAt: '2026-06-01T00:00:00.000+03:00',
      }),
      'utf8',
    );
    const store = createStore();

    const detail = await store.read('Порт.json');

    expect(detail).toEqual({
      concept: 'Туман над портом.',
      content: '',
      createdAt: '2026-05-01T00:00:00.000+03:00',
      firstMessage: '',
      id: 'Порт.json',
      name: 'Порт',
      tags: ['море'],
      updatedAt: '2026-06-01T00:00:00.000+03:00',
    });
    expect(await store.list()).toEqual([detail]);
  });

  it.each([null, 7, 'море', { 0: 'море' }])('a tag list stored as %j reads as no tags', async (tags) => {
    await fs.writeFile(filePath('Порт.json'), JSON.stringify({ name: 'Гавань', tags }), 'utf8');

    expect(await createStore().list()).toEqual([expect.objectContaining({ name: 'Гавань', tags: [] })]);
  });

  it('texts of a wrong type read as absent', async () => {
    const wrong = { concept: 1, content: ['Маяк погас.'], firstMessage: null, name: {} };
    await fs.writeFile(filePath('Порт.json'), JSON.stringify(wrong), 'utf8');

    expect(await createStore().read('Порт.json')).toMatchObject({
      concept: '',
      content: '',
      firstMessage: '',
      name: 'Порт',
    });
  });

  it('reading never rewrites the stored file', async () => {
    const text = '{"content":"Маяк погас.","tags":[" море "],"extensions":{"тема":"море"}}';
    await fs.writeFile(filePath('Порт.json'), text, 'utf8');
    const store = createStore();

    await store.list();
    await store.read('Порт.json');

    expect(await fs.readFile(filePath('Порт.json'), 'utf8')).toBe(text);
  });

  it('a save keeps the top-level fields the editor does not know and the creation time', async () => {
    const unknownFields = { extensions: { вложенное: { пусто: null } }, folder: 'Гавань \u{1F409}', order: 0 };
    await fs.writeFile(
      filePath('Порт.json'),
      JSON.stringify({ ...unknownFields, createdAt: '2026-01-01T00:00:00+03:00', name: 'Старое имя' }),
      'utf8',
    );

    const saved = await createStore().update('Порт.json', () => EDITED);

    expect(saved).toEqual({ ...EDITED, createdAt: '2026-01-01T00:00:00+03:00', id: 'Порт.json', updatedAt: SAVED_AT });
    expect(JSON.parse(await fs.readFile(filePath('Порт.json'), 'utf8'))).toEqual({
      ...unknownFields,
      ...EDITED,
      createdAt: '2026-01-01T00:00:00+03:00',
      updatedAt: SAVED_AT,
    });
  });

  it('a save whose change is refused leaves the file as it was, and the next save goes through', async () => {
    const text = '{"firstMessage":"Кто здесь?","name":"Порт"}';
    await fs.writeFile(filePath('Порт.json'), text, 'utf8');
    const store = createStore();

    const refused = store.update('Порт.json', (stored) => {
      throw new Error(`refused after «${stored.firstMessage}»`);
    });

    await expect(refused).rejects.toThrow('refused after «Кто здесь?»');
    expect(await fs.readFile(filePath('Порт.json'), 'utf8')).toBe(text);
    await expect(store.update('Порт.json', () => EDITED)).resolves.toMatchObject(EDITED);
  });

  it('a file starting with a byte order mark is read', async () => {
    await fs.writeFile(filePath('Порт.json'), `\u{FEFF}${JSON.stringify({ name: 'Гавань' })}`, 'utf8');

    expect(await createStore().read('Порт.json')).toMatchObject({ name: 'Гавань' });
  });
});
