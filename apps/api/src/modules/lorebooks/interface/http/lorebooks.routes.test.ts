import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import {
  LOREBOOK_ENTRY_CONTENT_MAX_LENGTH,
  LOREBOOK_ENTRY_MAX_COUNT,
  LOREBOOK_NAME_MAX_LENGTH,
} from '@immersion/contracts/fields';
import { ChatReplyPromptPreviewResponseSchema } from '@immersion/contracts/generation';
import {
  type LorebookDetailDto,
  LorebookDetailResponseSchema,
  LorebookListResponseSchema,
} from '@immersion/contracts/lorebooks';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { beforeEach, describe, expect, it } from 'vitest';

import type { LogLine } from '../../../../test-support/capturing-logger.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const SILLYTAVERN_WORLD = fileURLToPath(
  new URL('../../../../../testdata/library/sillytavern-world.json', import.meta.url),
);
const EMOJI = '\u{1F409}';

describe('lorebook routes: file names as ids', () => {
  const api = useTestApi();

  const lorebookUrl = (id: string): string => `/api/lorebooks/${encodeURIComponent(id)}`;
  const lorebooksDirectory = (): string => path.join(api().dataRoot, 'worlds');

  async function createLorebook(name: string, content = `Текст: ${name}`): Promise<LorebookDetailDto> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/lorebooks',
      payload: { entries: [{ content }], name, tags: [] },
    });
    expect(response.statusCode).toBe(201);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  async function listedIds(): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/lorebooks' });
    expect(response.statusCode).toBe(200);
    return LorebookListResponseSchema.parse(response.json()).items.map((item) => item.id);
  }

  async function readLorebook(id: string): Promise<LorebookDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: lorebookUrl(id) });
    expect(response.statusCode).toBe(200);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  async function writeLorebookFile(fileName: string, name: string): Promise<void> {
    await fs.mkdir(lorebooksDirectory(), { recursive: true });
    await fs.writeFile(path.join(lorebooksDirectory(), fileName), JSON.stringify({ entries: [], name }), 'utf8');
  }

  it('a name ending in a dot round-trips through create, list, get and delete', async () => {
    const created = await createLorebook('Mr.');

    expect(created.id).toBe('Mr.json');
    expect(await listedIds()).toEqual(['Mr.json']);
    expect(await readLorebook(created.id)).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: lorebookUrl(created.id) })).statusCode).toBe(204);
    expect(await listedIds()).toEqual([]);
  });

  it('a file already named Mr..json on disk is listed, opened and deleted', async () => {
    await writeLorebookFile('Mr..json', 'Mr.');

    expect(await listedIds()).toEqual(['Mr..json']);
    expect(await readLorebook('Mr..json')).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: lorebookUrl('Mr..json') })).statusCode).toBe(204);
    expect(await fs.readdir(lorebooksDirectory())).toEqual([]);
  });

  it('a file whose name is exactly 200 characters is listed, opened, saved and deleted', async () => {
    const id = `${'a'.repeat(195)}.json`;
    await writeLorebookFile(id, 'На пределе');

    expect(await listedIds()).toEqual([id]);
    expect(await readLorebook(id)).toMatchObject({ name: 'На пределе' });
    const saved = await api().app.inject({
      method: 'PUT',
      url: lorebookUrl(id),
      payload: { entries: [], name: 'На пределе', tags: [] },
    });
    expect(saved.statusCode).toBe(200);
    expect((await api().app.inject({ method: 'DELETE', url: lorebookUrl(id) })).statusCode).toBe(204);
  });

  it('a file whose name is longer than 200 characters is skipped and warned once across two lists', async () => {
    const longName = `${'a'.repeat(196)}.json`;
    await writeLorebookFile(longName, 'Длинное имя');
    await writeLorebookFile('Обычный.json', 'Обычный');

    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([
      expect.objectContaining({ fileName: longName }),
    ]);
  });

  it('a hidden file is skipped without a warning', async () => {
    await writeLorebookFile('.hidden.json', 'Скрытый');

    expect(await listedIds()).toEqual([]);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('two names that differ only in letter case never overwrite each other', async () => {
    const upper = await createLorebook('Mr.');
    const lower = await createLorebook('mr.');

    expect(lower.id).not.toBe(upper.id);
    expect(await readLorebook(upper.id)).toMatchObject({ entries: [{ content: 'Текст: Mr.' }], name: 'Mr.' });
    expect(await readLorebook(lower.id)).toMatchObject({ entries: [{ content: 'Текст: mr.' }], name: 'mr.' });
  });

  it('a Windows device name gets a prefix, so the file is never the device', async () => {
    const device = await createLorebook('CON');
    const deviceWithExtension = await createLorebook('con.v2');

    expect(device.id).toBe('_CON.json');
    expect(deviceWithExtension.id).toBe('_con.v2.json');
    expect(await readLorebook(device.id)).toMatchObject({ name: 'CON' });
  });

  it('a name of four-byte characters is cut to fit the file system and round-trips', async () => {
    const created = await createLorebook(EMOJI.repeat(90));

    expect(created.id).toBe(`${EMOJI.repeat(50)}.json`);
    expect(await readLorebook(created.id)).toMatchObject({ name: EMOJI.repeat(90) });
  });

  it('two concurrent creates of one name keep both entities', async () => {
    const [first, second] = await Promise.all([createLorebook('Эля', 'первая'), createLorebook('Эля', 'вторая')]);

    expect(first.id).not.toBe(second.id);
    expect(await readLorebook(first.id)).toMatchObject({ entries: [expect.objectContaining({ content: 'первая' })] });
    expect(await readLorebook(second.id)).toMatchObject({ entries: [expect.objectContaining({ content: 'вторая' })] });
    expect((await listedIds()).sort()).toEqual([first.id, second.id].sort());
  });

  it('the first create into a data root without the directory succeeds', async () => {
    await expect(fs.access(lorebooksDirectory())).rejects.toMatchObject({ code: 'ENOENT' });

    const created = await createLorebook('Эля');

    expect(created.id).toBe('Эля.json');
    expect(await fs.readdir(lorebooksDirectory())).toEqual(['Эля.json']);
  });
});

describe('lorebook routes: stored files', () => {
  const api = useTestApi();

  const lorebookUrl = (id: string): string => `/api/lorebooks/${encodeURIComponent(id)}`;
  const lorebookPath = (fileName: string): string => path.join(api().dataRoot, 'worlds', fileName);

  async function seedFile(fileName: string, text: string): Promise<void> {
    await fs.mkdir(path.dirname(lorebookPath(fileName)), { recursive: true });
    await fs.writeFile(lorebookPath(fileName), text, 'utf8');
  }

  async function listedIds(): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/lorebooks' });
    expect(response.statusCode).toBe(200);
    return LorebookListResponseSchema.parse(response.json()).items.map((item) => item.id);
  }

  function linesAt(level: string): LogLine[] {
    return api().logs.lines.filter((line) => line.level === level);
  }

  const save = (id: string) =>
    api().app.inject({
      method: 'PUT',
      url: lorebookUrl(id),
      payload: { entries: [{ content: 'Новый текст' }], name: 'Новое имя', tags: [] },
    });

  it('a file holding JSON null is skipped with one warning, and the other lorebooks are listed', async () => {
    await seedFile('Пустой.json', 'null');
    await seedFile('Целый.json', JSON.stringify({ entries: [], name: 'Целый' }));

    expect(await listedIds()).toEqual(['Целый.json']);
    expect(await listedIds()).toEqual(['Целый.json']);
    expect(linesAt('warn')).toEqual([
      expect.objectContaining({ directory: path.dirname(lorebookPath('Пустой.json')), fileName: 'Пустой.json' }),
    ]);
  });

  it.each([
    ['cut-off JSON', '{ "name": "Мир", "entries": ['],
    ['JSON null', 'null'],
    ['a bare JSON string', '""'],
    ['a top-level list', '[{ "content": "Город у моря." }]'],
  ])('%s answers a logged 500 to a read and a save, stays untouched and can be deleted', async (_case, text) => {
    await seedFile('Мир.json', text);

    const read = await api().app.inject({ method: 'GET', url: lorebookUrl('Мир.json') });
    const saved = await save('Мир.json');

    for (const response of [read, saved]) {
      expect(response.statusCode).toBe(500);
      expect(ApiProblemSchema.parse(response.json()).code).toBe('lorebook_unreadable');
    }
    expect(linesAt('error').map((line) => line.code)).toEqual(['lorebook_unreadable', 'lorebook_unreadable']);
    expect(await fs.readFile(lorebookPath('Мир.json'), 'utf8')).toBe(text);

    const deleted = await api().app.inject({ method: 'DELETE', url: lorebookUrl('Мир.json') });
    expect(deleted.statusCode).toBe(204);
  });

  it('a read, a save and a delete of a file that is not .json answer 404 and leave the file', async () => {
    await seedFile('заметки.txt', '{ "name": "Заметки" }');

    const statuses = [
      (await api().app.inject({ method: 'GET', url: lorebookUrl('заметки.txt') })).statusCode,
      (await save('заметки.txt')).statusCode,
      (await api().app.inject({ method: 'DELETE', url: lorebookUrl('заметки.txt') })).statusCode,
    ];

    expect(statuses).toEqual([404, 404, 404]);
    expect(await fs.readFile(lorebookPath('заметки.txt'), 'utf8')).toBe('{ "name": "Заметки" }');
  });

  it('a save issued after a delete answers 404 and does not recreate the file', async () => {
    await seedFile('Мир.json', JSON.stringify({ entries: [], name: 'Мир' }));

    const [deleted, saved] = await Promise.all([
      api().app.inject({ method: 'DELETE', url: lorebookUrl('Мир.json') }),
      save('Мир.json'),
    ]);

    expect([deleted.statusCode, saved.statusCode]).toEqual([204, 404]);
    expect(await listedIds()).toEqual([]);
  });
});

describe('lorebook routes: a SillyTavern world', () => {
  const api = useTestApi({ fixture: 'smoke' });
  const WORLD_ID = 'Мыс.json';
  const worldUrl = `/api/lorebooks/${encodeURIComponent(WORLD_ID)}`;
  const worldPath = (): string => path.join(api().dataRoot, 'worlds', WORLD_ID);

  beforeEach(async () => {
    await fs.mkdir(path.dirname(worldPath()), { recursive: true });
    await fs.copyFile(SILLYTAVERN_WORLD, worldPath());
  });

  async function readWorld(): Promise<LorebookDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: worldUrl });
    expect(response.statusCode, response.body).toBe(200);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  async function saveWorld(payload: object): Promise<LorebookDetailDto> {
    const response = await api().app.inject({ method: 'PUT', payload, url: worldUrl });
    expect(response.statusCode, response.body).toBe(200);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  async function storedEntries(filePath: string): Promise<unknown> {
    return (JSON.parse(await fs.readFile(filePath, 'utf8')) as { entries: unknown }).entries;
  }

  it('reads with its disabled entry off and its order as the priority', async () => {
    expect((await readWorld()).entries).toEqual([
      expect.objectContaining({ enabled: true, id: '0', priority: 100 }),
      expect.objectContaining({ enabled: false, id: '1', priority: 120 }),
      expect.objectContaining({ enabled: true, id: '2', priority: 150 }),
    ]);
  });

  it('keeps every entry as it was when it is read and saved unchanged', async () => {
    const { entries, name, tags } = await readWorld();

    await saveWorld({ entries, name, tags });

    expect(await storedEntries(worldPath())).toEqual(await storedEntries(SILLYTAVERN_WORLD));
  });

  it('keeps every entry as it was when a client that knows no ids saves it unchanged', async () => {
    const { entries, name, tags } = await readWorld();

    await saveWorld({ entries: entries.map(({ id: _id, ...fields }) => fields), name, tags });

    expect(await storedEntries(worldPath())).toEqual(await storedEntries(SILLYTAVERN_WORLD));
  });

  it('saving twice with the ids of the first answer keeps one copy of a new entry', async () => {
    const { entries, name, tags } = await readWorld();
    const added = { content: 'Грот затоплен.', enabled: true, id: null, keys: ['грот'], priority: 0 };

    const first = await saveWorld({ entries: [...entries, added], name, tags });
    const second = await saveWorld({ entries: first.entries, name, tags });

    expect(first.entries.map(({ id }) => id)).toEqual(['0', '1', '2', '3']);
    expect(second.entries).toEqual(first.entries);
  });

  it.each([
    ['an empty id', { id: '' }],
    ['an id over 64 characters', { id: '1'.repeat(65) }],
    ['a priority outside the range', { priority: 1_000_000_001 }],
  ])('refuses %s with 400 and leaves the file', async (_case, patch) => {
    const before = await fs.readFile(worldPath(), 'utf8');

    const response = await api().app.inject({
      method: 'PUT',
      payload: { entries: [{ content: 'Маяк', ...patch }], name: 'Мыс', tags: [] },
      url: worldUrl,
    });

    expect(response.statusCode).toBe(400);
    expect(await fs.readFile(worldPath(), 'utf8')).toBe(before);
  });

  it('gives a prompt its enabled entries by order, and never the disabled one', async () => {
    const { app, settings } = api();
    await settings.useExternalProvider({ url: 'http://127.0.0.1:6031' });
    const created = await app.inject({ method: 'POST', payload: { title: 'Мыс' }, url: '/api/chats' });
    const chatId = CreateChatResponseSchema.parse(created.json()).chat.id;
    const bound = await app.inject({
      method: 'PUT',
      payload: { lorebookIds: [WORLD_ID] },
      url: `/api/chats/${chatId}/lorebooks`,
    });
    expect(bound.statusCode, bound.body).toBe(200);

    const response = await app.inject({
      method: 'POST',
      payload: { chatId, draftUserMessage: 'Где маяк?' },
      url: '/api/generation/chat-reply-preview',
    });

    expect(response.statusCode, response.body).toBe(200);
    const prompt = ChatReplyPromptPreviewResponseSchema.parse(response.json()).diagnostics.systemPromptText ?? '';
    expect(prompt).toContain('Порт живёт рыбой');
    expect(prompt.indexOf('Порт живёт рыбой')).toBeLessThan(prompt.indexOf('Маяк на мысе погас'));
    expect(prompt).not.toContain('спрятан вход в грот');
  });
});

describe('lorebook routes: importing a file', () => {
  const api = useTestApi();

  const directory = (): string => path.join(api().dataRoot, 'worlds');
  const storedFile = async (id: string): Promise<unknown> =>
    JSON.parse(await fs.readFile(path.join(directory(), id), 'utf8')) as unknown;

  const importBytes = (bytes: Buffer, fileName: string) =>
    api().app.inject({
      method: 'POST',
      payload: { contentBase64: bytes.toString('base64'), fileName },
      url: '/api/lorebooks/import',
    });

  async function importContent(content: object, fileName: string): Promise<LorebookDetailDto> {
    const response = await importBytes(Buffer.from(JSON.stringify(content), 'utf8'), fileName);
    expect(response.statusCode, response.body).toBe(201);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  async function readLorebook(id: string): Promise<LorebookDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/lorebooks/${encodeURIComponent(id)}` });
    expect(response.statusCode, response.body).toBe(200);
    return LorebookDetailResponseSchema.parse(response.json()).lorebook;
  }

  it('reads a SillyTavern world as the same file in the data folder, and keeps its entries as they are', async () => {
    const bytes = await fs.readFile(SILLYTAVERN_WORLD);

    const response = await importBytes(bytes, 'sillytavern-world.json');
    expect(response.statusCode, response.body).toBe(201);
    const imported = LorebookDetailResponseSchema.parse(response.json()).lorebook;
    await fs.copyFile(SILLYTAVERN_WORLD, path.join(directory(), 'Копия.json'));

    expect(imported).toMatchObject({ id: 'sillytavern-world.json', name: 'sillytavern-world' });
    expect(imported.entries).toEqual((await readLorebook('Копия.json')).entries);
    expect(await readLorebook(imported.id)).toEqual(imported);
    expect(await storedFile(imported.id)).toEqual({
      ...(JSON.parse(bytes.toString('utf8')) as object),
      createdAt: imported.createdAt,
      name: 'sillytavern-world',
      updatedAt: imported.updatedAt,
    });
  });

  it('keeps an entry that SillyTavern switched off switched off', async () => {
    const imported = await importContent(
      {
        entries: {
          0: { content: 'Порт живёт рыбой.', disable: false, key: ['порт'], order: 150 },
          1: { content: 'Смотритель и есть убийца.', disable: true, key: ['смотритель'], order: 100 },
        },
        name: 'Мыс',
      },
      'Мыс.json',
    );

    expect(imported.entries).toEqual([
      { content: 'Порт живёт рыбой.', enabled: true, id: '0', keys: ['порт'], priority: 150 },
      { content: 'Смотритель и есть убийца.', enabled: false, id: '1', keys: ['смотритель'], priority: 100 },
    ]);
  });

  it('keeps unknown fields and values that are not entries, and reads a single text key', async () => {
    const content = {
      entries: [null, { content: 'Маяк горит.', key: 'маяк' }],
      extensions: { погода: 'туман' },
      name: 'Побережье',
      tags: ['море', 7],
    };

    const imported = await importContent(content, 'export (1).json');

    expect(imported).toMatchObject({
      entries: [{ content: 'Маяк горит.', enabled: true, keys: ['маяк'], priority: 0 }],
      id: 'Побережье.json',
      name: 'Побережье',
      tags: ['море'],
    });
    expect(await storedFile(imported.id)).toMatchObject(content);
  });

  it('keeps a world over the save limits as it is', async () => {
    const longText = 'ё'.repeat(LOREBOOK_ENTRY_CONTENT_MAX_LENGTH + 1);
    const entries = Array.from({ length: LOREBOOK_ENTRY_MAX_COUNT + 1 }, () => ({ content: longText, keys: ['маяк'] }));
    const content = { entries: entries.slice(0, 60), name: 'Я'.repeat(LOREBOOK_NAME_MAX_LENGTH + 1) };

    const long = await importContent(content, 'Длинный.json');
    const crowded = await importContent({ entries: entries.map((entry) => ({ ...entry, content: '' })) }, 'Много.json');

    expect(long.name).toBe(content.name);
    expect(long.entries.map((entry) => entry.content.length)).toEqual(Array(60).fill(longText.length));
    expect(crowded.entries).toHaveLength(LOREBOOK_ENTRY_MAX_COUNT + 1);
    expect(await readLorebook(long.id)).toEqual(long);
  });

  it('makes two lorebooks of one file imported twice at once', async () => {
    const twice = [importContent({ entries: [] }, 'Мой мыс.json'), importContent({ entries: [] }, 'Мой мыс.json')];

    const [first, second] = await Promise.all(twice);

    expect(first?.id).not.toBe(second?.id);
    expect([first?.name, second?.name]).toEqual(['Мой мыс', 'Мой мыс']);
    expect((await fs.readdir(directory())).sort()).toEqual([first?.id, second?.id].sort());
  });

  it.each([
    ['empty', Buffer.alloc(0), 'Файл пуст.'],
    ['not UTF-8', Buffer.from('{ "name": "\xCC\xFB\xF1" }', 'latin1'), 'Файл не в кодировке UTF-8.'],
    ['cut off', Buffer.from('{ "name": "Мыс"', 'utf8'), 'Файл не является JSON.'],
    ['null', Buffer.from('null', 'utf8'), 'Файл лорбука должен содержать JSON-объект.'],
    ['a list', Buffer.from('[1, 2, 3]', 'utf8'), 'Файл лорбука должен содержать JSON-объект.'],
    [
      'nested as deep as its size allows',
      Buffer.from(`{"entries":${'['.repeat(3_000_000)}${']'.repeat(3_000_000)}}`, 'utf8'),
      'В файле больше 64 уровней вложенности — импорт невозможен.',
    ],
    [
      'far larger once indented',
      Buffer.from(`{"чужое":${'['.repeat(60)}1${',1'.repeat(300_000)}${']'.repeat(60)}}`, 'utf8'),
      'В библиотеке файл занял бы больше 30 МБ — импорт невозможен.',
    ],
  ])('refuses a file that is %s with 400, names the problem in Russian and writes nothing', async (_case, bytes, message) => {
    const response = await importBytes(bytes, 'Мыс.json');

    expect(response.statusCode).toBe(400);
    expect(ApiProblemSchema.parse(response.json())).toEqual({ code: 'invalid_lorebook_file', message });
    await expect(fs.access(directory())).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
