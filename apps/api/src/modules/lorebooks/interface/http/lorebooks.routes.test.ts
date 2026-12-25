import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type LorebookDetailDto,
  LorebookDetailResponseSchema,
  LorebookListResponseSchema,
} from '@immersion/contracts/lorebooks';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { describe, expect, it } from 'vitest';

import type { LogLine } from '../../../../test-support/capturing-logger.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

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
