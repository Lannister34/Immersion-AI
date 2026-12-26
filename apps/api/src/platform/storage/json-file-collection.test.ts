import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { type CapturingLogger, createCapturingLogger, type LogLine } from '../../test-support/capturing-logger.js';
import { failFileStatOf } from '../../test-support/failing-file-operations.js';
import { createManualClock } from '../../test-support/manual-clock.js';
import { useTemporaryDataRoot } from '../../test-support/use-temporary-data-root.js';
import { createKeyedSerialQueue, type KeyedSerialQueue } from '../concurrency/keyed-serial-queue.js';
import { createJsonFileCollection, type JsonFileCollection } from './json-file-collection.js';

interface Note {
  readonly text: string;
}

const NoteSchema: z.ZodType<Note> = z.object({ text: z.string() });
const START = '2026-12-25T10:00:00.000Z';
const MODIFIED_AT = new Date('2026-05-01T00:00:00.000Z');

describe('createJsonFileCollection', () => {
  const dataRoot = useTemporaryDataRoot();
  const directory = (): string => path.join(dataRoot(), 'заметки');
  const filePath = (fileName: string): string => path.join(directory(), fileName);

  function createCollection(
    logs: CapturingLogger = createCapturingLogger(),
    writeQueue: KeyedSerialQueue<string> = createKeyedSerialQueue(),
  ): JsonFileCollection<Note> {
    return createJsonFileCollection({
      clock: createManualClock({ start: new Date(START), stepMs: 1_000 }),
      directory: directory(),
      fallbackBaseName: 'note',
      logger: logs.logger,
      storedSchema: NoteSchema,
      writeQueue,
    });
  }

  async function seed(fileName: string, text: string, modifiedAt: Date = MODIFIED_AT): Promise<void> {
    await fs.mkdir(directory(), { recursive: true });
    await fs.writeFile(filePath(fileName), text, 'utf8');
    await fs.utimes(filePath(fileName), modifiedAt, modifiedAt);
  }

  const idsOf = async (collection: JsonFileCollection<Note>): Promise<string[]> =>
    (await collection.list()).map((document) => document.id);
  const warningsOf = (logs: CapturingLogger): LogLine[] => logs.lines.filter((line) => line.level === 'warn');

  it('lists documents newest first by the stored update time, else by the time of the file', async () => {
    await seed('Старая.json', JSON.stringify({ text: 'а', updatedAt: '2026-01-01T00:00:00.000Z' }));
    await seed('Без даты.json', JSON.stringify({ text: 'б' }));
    await seed('Новая.json', JSON.stringify({ text: 'в', updatedAt: '2026-09-01T00:00:00.000Z' }));

    expect((await createCollection().list()).map(({ id, updatedAt }) => [id, updatedAt])).toEqual([
      ['Новая.json', '2026-09-01T00:00:00.000Z'],
      ['Без даты.json', MODIFIED_AT.toISOString()],
      ['Старая.json', '2026-01-01T00:00:00.000Z'],
    ]);
  });

  it('lists nothing while the directory does not exist', async () => {
    expect(await createCollection().list()).toEqual([]);
  });

  it('skips damaged files with one warning each, which names the file and quotes none of its text', async () => {
    await seed('Обрыв.json', '{ "text": "секрет');
    await seed('Null.json', 'null');
    await seed('Массив.json', '[]');
    await seed('Чужая схема.json', '{ "text": 7 }');
    await seed('Целая.json', '{ "text": "цела" }');
    const logs = createCapturingLogger();
    const collection = createCollection(logs);

    expect(await idsOf(collection)).toEqual(['Целая.json']);
    expect(await idsOf(collection)).toEqual(['Целая.json']);

    expect(Object.fromEntries(warningsOf(logs).map((line) => [line.fileName, line.damage]))).toEqual({
      'Null.json': 'not_an_object',
      'Массив.json': 'not_an_object',
      'Обрыв.json': 'invalid_json',
      'Чужая схема.json': 'schema_mismatch',
    });
    expect(warningsOf(logs)).toHaveLength(4);
    expect(JSON.stringify(logs.lines)).not.toContain('секрет');
  });

  it('warns again only after a damaged file changes', async () => {
    await seed('Мир.json', '{');
    const logs = createCapturingLogger();
    const collection = createCollection(logs);

    await collection.list();
    await collection.read('Мир.json');
    expect(warningsOf(logs)).toHaveLength(1);

    await seed('Мир.json', '[', new Date('2026-05-02T00:00:00.000Z'));
    await collection.list();
    expect(warningsOf(logs)).toHaveLength(2);
  });

  it('a file that cannot be opened is skipped with one warning until it opens again', async () => {
    await seed('Занята.json', '{ "text": "занята" }');
    await seed('Свободна.json', '{ "text": "свободна" }');
    const logs = createCapturingLogger();
    const collection = createCollection(logs);

    failFileStatOf('Занята.json', 'EBUSY');
    expect(await idsOf(collection)).toEqual(['Свободна.json']);
    expect(await idsOf(collection)).toEqual(['Свободна.json']);
    expect(warningsOf(logs)).toEqual([expect.objectContaining({ fileName: 'Занята.json' })]);

    vi.restoreAllMocks();
    expect((await idsOf(collection)).sort()).toEqual(['Занята.json', 'Свободна.json'].sort());
    failFileStatOf('Занята.json', 'EBUSY');
    await collection.list();
    expect(warningsOf(logs)).toHaveLength(2);
  });

  it('ignores temporary files, foreign extensions and directories', async () => {
    await seed('.Мир.json.12.0f8fad5b-d9cb-469f-a165-70867728950e.tmp', '{ "text": "временный" }');
    await seed('.скрытая.json', '{ "text": "скрытая" }');
    await seed('заметка.txt', '{ "text": "текст" }');
    await seed('Мир.JSON', '{ "text": "мир" }');
    await fs.mkdir(filePath('Папка.json'));
    const logs = createCapturingLogger();
    const collection = createCollection(logs);

    expect(await idsOf(collection)).toEqual(['Мир.JSON']);
    expect(await collection.read('Папка.json')).toEqual({ kind: 'missing' });
    expect(warningsOf(logs)).toEqual([]);
  });

  it('tells a missing document from a damaged one', async () => {
    await seed('Мир.json', 'null');
    const collection = createCollection();

    expect(await collection.read('Нет.json')).toEqual({ kind: 'missing' });
    expect(await collection.read('Мир.json')).toEqual({ kind: 'damaged' });
  });

  it('has a document whose file is there, readable or not', async () => {
    await seed('Мир.json', 'null');
    await fs.mkdir(filePath('Папка.json'));
    await seed('заметка.txt', '{ "text": "текст" }');
    const collection = createCollection();

    expect(await collection.has('Мир.json')).toBe(true);
    for (const id of ['Нет.json', 'Папка.json', 'заметка.txt', '../заметки/Мир.json']) {
      expect(await collection.has(id)).toBe(false);
    }

    failFileStatOf('Мир.json', 'EBUSY');
    await expect(collection.has('Мир.json')).rejects.toMatchObject({ code: 'EBUSY' });
  });

  it('an id with another extension, a path or a leading dot names nothing', async () => {
    await seed('заметка.txt', '{ "text": "текст" }');
    await fs.writeFile(path.join(dataRoot(), 'снаружи.json'), '{ "text": "снаружи" }', 'utf8');
    const collection = createCollection();

    for (const id of ['заметка.txt', '../снаружи.json', '.скрытая.json', '']) {
      expect(await collection.read(id)).toEqual({ kind: 'missing' });
      expect(await collection.update(id, () => ({ text: 'новый' }))).toEqual({ kind: 'missing' });
      expect(await collection.delete(id)).toBe(false);
    }
    expect(await fs.readdir(directory())).toEqual(['заметка.txt']);
    expect(await fs.readFile(path.join(dataRoot(), 'снаружи.json'), 'utf8')).toBe('{ "text": "снаружи" }');
  });

  it('warns once about an id that is not a plain file name, but not about such a name of a foreign file', async () => {
    await seed(`${'a'.repeat(200)}.txt`, '{ "text": "текст" }');
    const logs = createCapturingLogger();
    const collection = createCollection(logs);

    await collection.list();
    expect(warningsOf(logs)).toEqual([]);

    for (const id of ['Мир.json:поток', 'Мир.json:поток']) {
      expect(await collection.read(id)).toEqual({ kind: 'missing' });
    }
    expect(warningsOf(logs)).toEqual([expect.objectContaining({ fileName: 'Мир.json:поток' })]);
  });

  it('a create stamps both times from the clock and gives a clashing name a suffix', async () => {
    const collection = createCollection();

    const first = await collection.create('Мир', { text: 'первый' });
    const second = await collection.create('Мир', { text: 'второй' });

    expect(first).toEqual({ createdAt: START, id: 'Мир.json', stored: { text: 'первый' }, updatedAt: START });
    expect(second.id).toMatch(/^Мир-[0-9a-f]{8}\.json$/u);
    expect(await collection.read('Мир.json')).toEqual({ document: first, kind: 'found' });
    expect(await collection.read(second.id)).toEqual({ document: second, kind: 'found' });
  });

  it('a create passes over a name whose reserved sibling is taken', async () => {
    await seed('Мир.txt', 'занято');
    const collection = createJsonFileCollection({
      clock: createManualClock(),
      directory: directory(),
      fallbackBaseName: 'note',
      logger: createCapturingLogger().logger,
      reservedSiblings: (fileName) => [fileName.replace(/\.json$/u, '.txt')],
      storedSchema: NoteSchema,
      writeQueue: createKeyedSerialQueue(),
    });

    expect((await collection.create('Мир', { text: 'первый' })).id).toMatch(/^Мир-[0-9a-f]{8}\.json$/u);
  });

  it('refuses to store fields its own schema could not read back', async () => {
    await seed('Мир.json', '{ "text": "мир" }');
    const collection = createCollection();

    await expect(collection.create('Новый', { text: 7 })).rejects.toBeInstanceOf(z.ZodError);
    await expect(collection.update('Мир.json', () => ({ text: 7 }))).rejects.toBeInstanceOf(z.ZodError);

    expect(await fs.readdir(directory())).toEqual(['Мир.json']);
    expect(await fs.readFile(filePath('Мир.json'), 'utf8')).toBe('{ "text": "мир" }');
  });

  it('an import keeps every field of the file, names it after the file and stamps both times', async () => {
    const collection = createCollection();
    const bytes = Buffer.from(
      `\uFEFF${JSON.stringify({ createdAt: '2020-01-01', name: ' ', text: 'маяк', чужое: { поле: [1, null] } })}`,
      'utf8',
    );

    const first = await collection.importFile({ bytes, fileName: 'Мой мыс v1.2.JSON' });
    const second = await collection.importFile({ bytes, fileName: 'Мой мыс v1.2.JSON' });

    if (first.kind !== 'created' || second.kind !== 'created') throw new Error('the import was refused');
    expect(first.document).toEqual({
      createdAt: START,
      id: 'Мой_мыс_v1.2.json',
      stored: { text: 'маяк' },
      updatedAt: START,
    });
    expect(second.document.id).toMatch(/^Мой_мыс_v1\.2-[0-9a-f]{8}\.json$/u);
    expect(JSON.parse(await fs.readFile(filePath(first.document.id), 'utf8'))).toEqual({
      createdAt: START,
      name: 'Мой мыс v1.2',
      text: 'маяк',
      updatedAt: START,
      чужое: { поле: [1, null] },
    });
  });

  it('an import takes the name the file holds before the name of the file', async () => {
    const collection = createCollection();

    const imported = await collection.importFile({
      bytes: Buffer.from('{ "name": "Гавань", "text": "" }', 'utf8'),
      fileName: 'export (1).json',
    });

    expect(imported).toMatchObject({ document: { id: 'Гавань.json' }, kind: 'created' });
  });

  it.each([
    '../../побег.json',
    '..\\побег.json',
    '/',
    '.json',
    'CON.json',
  ])('an import of a file named %j stays inside the directory and can be read back', async (fileName) => {
    const collection = createCollection();

    const imported = await collection.importFile({ bytes: Buffer.from('{ "text": "маяк" }', 'utf8'), fileName });

    if (imported.kind !== 'created') throw new Error('the import was refused');
    expect(await fs.readdir(dataRoot())).toEqual(['заметки']);
    expect(await fs.readdir(directory())).toEqual([imported.document.id]);
    expect(await collection.read(imported.document.id)).toEqual({ document: imported.document, kind: 'found' });
  });

  it.each([
    ['empty', Buffer.alloc(0)],
    ['invalid_utf8', Buffer.from('{ "text": "\xFF" }', 'latin1')],
    ['invalid_json', Buffer.from('{ "text": "маяк"', 'utf8')],
    ['not_an_object', Buffer.from('[{ "text": "маяк" }]', 'utf8')],
    ['schema_mismatch', Buffer.from('{ "text": 7 }', 'utf8')],
    ['too_deep', Buffer.from(`{"text":"маяк","чужое":${'['.repeat(5_000)}${']'.repeat(5_000)}}`, 'utf8')],
    [
      'too_large',
      Buffer.from(
        `{"text":"маяк","чужое":[${Array(5_500)
          .fill(`${'['.repeat(60)}1${']'.repeat(60)}`)
          .join()}]}`,
        'utf8',
      ),
    ],
  ])('refuses to import a file as %s and writes nothing', async (refusal, bytes) => {
    const collection = createCollection();

    expect(await collection.importFile({ bytes, fileName: 'Мыс.json' })).toEqual({ kind: 'refused', refusal });
    await expect(fs.access(directory())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('an update keeps the unknown fields and the creation time as written, and stamps the update time', async () => {
    await seed(
      'Мир.json',
      '{"__proto__":{"a":1},"extra":[1,null],"text":"старый","createdAt":"2026-01-01T00:00:00+03:00"}',
    );
    const collection = createCollection();

    const updated = await collection.update('Мир.json', (current) => ({ text: `${current.text}, новый` }));

    expect(updated).toEqual({
      document: {
        createdAt: '2026-01-01T00:00:00+03:00',
        id: 'Мир.json',
        stored: { text: 'старый, новый' },
        updatedAt: START,
      },
      kind: 'found',
    });
    expect(JSON.stringify(JSON.parse(await fs.readFile(filePath('Мир.json'), 'utf8')))).toBe(
      `{"__proto__":{"a":1},"extra":[1,null],"text":"старый, новый","createdAt":"2026-01-01T00:00:00+03:00","updatedAt":"${START}"}`,
    );
  });

  it('an update of a missing or damaged file writes nothing', async () => {
    await seed('Мир.json', '{ "text": ');
    const collection = createCollection();
    const change = vi.fn<(current: Note) => Record<string, unknown>>(() => ({ text: 'новый' }));

    expect(await collection.update('Нет.json', change)).toEqual({ kind: 'missing' });
    expect(await collection.update('Мир.json', change)).toEqual({ kind: 'damaged' });

    expect(change).not.toHaveBeenCalled();
    expect(await fs.readdir(directory())).toEqual(['Мир.json']);
    expect(await fs.readFile(filePath('Мир.json'), 'utf8')).toBe('{ "text": ');
  });

  it('an update whose read fails is refused and leaves the file as it was', async () => {
    await seed('Мир.json', '{ "text": "мир" }');
    failFileStatOf('Мир.json', 'EBUSY');

    await expect(createCollection().update('Мир.json', () => ({ text: 'новый' }))).rejects.toMatchObject({
      code: 'EBUSY',
    });
    expect(await fs.readFile(filePath('Мир.json'), 'utf8')).toBe('{ "text": "мир" }');
  });

  it('concurrent updates of one document each see the result of the one before', async () => {
    await seed('Мир.json', '{ "text": "0" }');
    const collection = createCollection();

    await Promise.all(
      ['1', '2', '3'].map((step) => collection.update('Мир.json', (current) => ({ text: current.text + step }))),
    );

    expect(await collection.read('Мир.json')).toMatchObject({ document: { stored: { text: '0123' } } });
  });

  it('a delete queued before an update leaves the file absent', async () => {
    await seed('Мир.json', '{ "text": "мир" }');
    const collection = createCollection();

    const [deleted, updated] = await Promise.all([
      collection.delete('Мир.json'),
      collection.update('Мир.json', () => ({ text: 'новый' })),
    ]);

    expect(deleted).toBe(true);
    expect(updated).toEqual({ kind: 'missing' });
    expect(await fs.readdir(directory())).toEqual([]);
    expect(await collection.delete('Мир.json')).toBe(false);
  });

  it('case variants of one id share a write lane, because NTFS folds the case of file names', async () => {
    await seed('Мир.json', '{ "text": "мир" }');
    const queue = createKeyedSerialQueue<string>();
    const lanes: string[] = [];
    const collection = createCollection(createCapturingLogger(), {
      get activeKeyCount() {
        return queue.activeKeyCount;
      },
      run(lane, operation) {
        lanes.push(lane);
        return queue.run(lane, operation);
      },
    });

    const [deleted, updated] = await Promise.all([
      collection.delete('Мир.json'),
      collection.update('мир.JSON', () => ({ text: 'новый' })),
    ]);

    expect(lanes).toHaveLength(2);
    expect(new Set(lanes).size).toBe(1);
    expect(deleted).toBe(true);
    expect(updated).toEqual({ kind: 'missing' });
    expect(await fs.readdir(directory())).toEqual([]);
  });
});
