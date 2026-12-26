import fs from 'node:fs/promises';
import path from 'node:path';

import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import { LIBRARY_IMPORT_MAX_BYTES, SCENARIO_FIELD_MAX_LENGTH } from '@immersion/contracts/fields';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import {
  type ScenarioDetailDto,
  ScenarioDetailResponseSchema,
  ScenarioListResponseSchema,
} from '@immersion/contracts/scenarios';
import { describe, expect, it } from 'vitest';

import type { LogLine } from '../../../../test-support/capturing-logger.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const EMOJI = '\u{1F409}';

describe('scenario routes: file names as ids', () => {
  const api = useTestApi();

  const scenarioUrl = (id: string): string => `/api/scenarios/${encodeURIComponent(id)}`;
  const scenariosDirectory = (): string => path.join(api().dataRoot, 'scenarios');

  async function createScenario(name: string, content = `Текст: ${name}`): Promise<ScenarioDetailDto> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/scenarios',
      payload: { concept: '', content, name, tags: [] },
    });
    expect(response.statusCode).toBe(201);
    return ScenarioDetailResponseSchema.parse(response.json()).scenario;
  }

  async function listedIds(): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/scenarios' });
    expect(response.statusCode).toBe(200);
    return ScenarioListResponseSchema.parse(response.json()).items.map((item) => item.id);
  }

  async function readScenario(id: string): Promise<ScenarioDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: scenarioUrl(id) });
    expect(response.statusCode).toBe(200);
    return ScenarioDetailResponseSchema.parse(response.json()).scenario;
  }

  async function writeScenarioFile(fileName: string, name: string): Promise<void> {
    await fs.mkdir(scenariosDirectory(), { recursive: true });
    await fs.writeFile(path.join(scenariosDirectory(), fileName), JSON.stringify({ content: '', name }), 'utf8');
  }

  it('a name ending in a dot round-trips through create, list, get and delete', async () => {
    const created = await createScenario('Mr.');

    expect(created.id).toBe('Mr.json');
    expect(await listedIds()).toEqual(['Mr.json']);
    expect(await readScenario(created.id)).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: scenarioUrl(created.id) })).statusCode).toBe(204);
    expect(await listedIds()).toEqual([]);
  });

  it('a file already named Mr..json on disk is listed, opened and deleted', async () => {
    await writeScenarioFile('Mr..json', 'Mr.');

    expect(await listedIds()).toEqual(['Mr..json']);
    expect(await readScenario('Mr..json')).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: scenarioUrl('Mr..json') })).statusCode).toBe(204);
    expect(await fs.readdir(scenariosDirectory())).toEqual([]);
  });

  it('a file whose name is exactly 200 characters is listed, opened, saved and deleted', async () => {
    const id = `${'a'.repeat(195)}.json`;
    await writeScenarioFile(id, 'На пределе');

    expect(await listedIds()).toEqual([id]);
    expect(await readScenario(id)).toMatchObject({ name: 'На пределе' });
    const saved = await api().app.inject({
      method: 'PUT',
      url: scenarioUrl(id),
      payload: { concept: '', content: 'Сохранено', name: 'На пределе', tags: [] },
    });
    expect(saved.statusCode).toBe(200);
    expect((await api().app.inject({ method: 'DELETE', url: scenarioUrl(id) })).statusCode).toBe(204);
  });

  it('a file whose name is longer than 200 characters is skipped and warned once across two lists', async () => {
    const longName = `${'a'.repeat(196)}.json`;
    await writeScenarioFile(longName, 'Длинное имя');
    await writeScenarioFile('Обычный.json', 'Обычный');

    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([
      expect.objectContaining({ fileName: longName }),
    ]);
  });

  it('a hidden file is skipped without a warning', async () => {
    await writeScenarioFile('.hidden.json', 'Скрытый');

    expect(await listedIds()).toEqual([]);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('two names that differ only in letter case never overwrite each other', async () => {
    const upper = await createScenario('Mr.');
    const lower = await createScenario('mr.');

    expect(lower.id).not.toBe(upper.id);
    expect(await readScenario(upper.id)).toMatchObject({ content: 'Текст: Mr.', name: 'Mr.' });
    expect(await readScenario(lower.id)).toMatchObject({ content: 'Текст: mr.', name: 'mr.' });
  });

  it('a Windows device name gets a prefix, so the file is never the device', async () => {
    const device = await createScenario('CON');
    const deviceWithExtension = await createScenario('con.v2');

    expect(device.id).toBe('_CON.json');
    expect(deviceWithExtension.id).toBe('_con.v2.json');
    expect(await readScenario(device.id)).toMatchObject({ name: 'CON' });
  });

  it('a name of four-byte characters is cut to fit the file system and round-trips', async () => {
    const created = await createScenario(EMOJI.repeat(90));

    expect(created.id).toBe(`${EMOJI.repeat(50)}.json`);
    expect(await readScenario(created.id)).toMatchObject({ name: EMOJI.repeat(90) });
  });

  it('two concurrent creates of one name keep both entities', async () => {
    const [first, second] = await Promise.all([createScenario('Эля', 'первая'), createScenario('Эля', 'вторая')]);

    expect(first.id).not.toBe(second.id);
    expect(await readScenario(first.id)).toMatchObject({ content: 'первая', name: 'Эля' });
    expect(await readScenario(second.id)).toMatchObject({ content: 'вторая', name: 'Эля' });
    expect((await listedIds()).sort()).toEqual([first.id, second.id].sort());
  });

  it('the first create into a data root without the directory succeeds', async () => {
    await expect(fs.access(scenariosDirectory())).rejects.toMatchObject({ code: 'ENOENT' });

    const created = await createScenario('Эля');

    expect(created.id).toBe('Эля.json');
    expect(await fs.readdir(scenariosDirectory())).toEqual(['Эля.json']);
  });
});

describe('scenario routes: stored files', () => {
  const api = useTestApi();

  const scenarioUrl = (id: string): string => `/api/scenarios/${encodeURIComponent(id)}`;
  const scenarioPath = (fileName: string): string => path.join(api().dataRoot, 'scenarios', fileName);

  async function seedFile(fileName: string, text: string): Promise<void> {
    await fs.mkdir(path.dirname(scenarioPath(fileName)), { recursive: true });
    await fs.writeFile(scenarioPath(fileName), text, 'utf8');
  }

  async function listedIds(): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/scenarios' });
    expect(response.statusCode).toBe(200);
    return ScenarioListResponseSchema.parse(response.json()).items.map((item) => item.id);
  }

  function linesAt(level: string): LogLine[] {
    return api().logs.lines.filter((line) => line.level === level);
  }

  const save = (id: string) =>
    api().app.inject({
      method: 'PUT',
      url: scenarioUrl(id),
      payload: { concept: '', content: 'Новый текст', name: 'Новое имя', tags: [] },
    });

  const startChat = (scenarioId: string) =>
    api().app.inject({ method: 'POST', url: '/api/chats', payload: { scenarioId } });

  it('a file holding JSON null is skipped with one warning, and the other scenarios are listed', async () => {
    await seedFile('Пустой.json', 'null');
    await seedFile('Целый.json', JSON.stringify({ content: '', name: 'Целый' }));

    expect(await listedIds()).toEqual(['Целый.json']);
    expect(await listedIds()).toEqual(['Целый.json']);
    expect(linesAt('warn')).toEqual([
      expect.objectContaining({ directory: path.dirname(scenarioPath('Пустой.json')), fileName: 'Пустой.json' }),
    ]);
  });

  it.each([
    ['cut-off JSON', '{ "name": "Порт", "tags": ['],
    ['JSON null', 'null'],
    ['a bare JSON string', '""'],
    ['a top-level list', '[{ "content": "Маяк погас." }]'],
  ])('%s answers a logged 500 to a read and a save, stays untouched and can be deleted', async (_case, text) => {
    await seedFile('Порт.json', text);

    const read = await api().app.inject({ method: 'GET', url: scenarioUrl('Порт.json') });
    const saved = await save('Порт.json');

    for (const response of [read, saved]) {
      expect(response.statusCode).toBe(500);
      expect(ApiProblemSchema.parse(response.json()).code).toBe('scenario_unreadable');
    }
    expect(linesAt('error').map((line) => line.code)).toEqual(['scenario_unreadable', 'scenario_unreadable']);
    expect(await fs.readFile(scenarioPath('Порт.json'), 'utf8')).toBe(text);

    const deleted = await api().app.inject({ method: 'DELETE', url: scenarioUrl('Порт.json') });
    expect(deleted.statusCode).toBe(204);
  });

  it('a create and a save answer the texts as sent, so the editor sees nothing left to save', async () => {
    const blank = { concept: ' ', content: '\n', firstMessage: '', name: 'Порт', tags: [] };

    const created = await api().app.inject({ method: 'POST', url: '/api/scenarios', payload: blank });
    const saved = await api().app.inject({ method: 'PUT', url: scenarioUrl('Порт.json'), payload: blank });

    expect(ScenarioDetailResponseSchema.parse(created.json()).scenario).toMatchObject(blank);
    expect(ScenarioDetailResponseSchema.parse(saved.json()).scenario).toMatchObject(blank);
  });

  it('a read, a save and a delete of a file that is not .json answer 404 and leave the file', async () => {
    await seedFile('заметки.txt', '{ "name": "Заметки" }');

    const statuses = [
      (await api().app.inject({ method: 'GET', url: scenarioUrl('заметки.txt') })).statusCode,
      (await save('заметки.txt')).statusCode,
      (await api().app.inject({ method: 'DELETE', url: scenarioUrl('заметки.txt') })).statusCode,
    ];

    expect(statuses).toEqual([404, 404, 404]);
    expect(await fs.readFile(scenarioPath('заметки.txt'), 'utf8')).toBe('{ "name": "Заметки" }');
  });

  it('a save issued after a delete answers 404 and does not recreate the file', async () => {
    await seedFile('Порт.json', JSON.stringify({ content: '', name: 'Порт' }));

    const [deleted, saved] = await Promise.all([
      api().app.inject({ method: 'DELETE', url: scenarioUrl('Порт.json') }),
      save('Порт.json'),
    ]);

    expect([deleted.statusCode, saved.statusCode]).toEqual([204, 404]);
    expect(await listedIds()).toEqual([]);
  });

  it('a chat cannot be started from a damaged scenario, which answers 404 like a deleted one', async () => {
    await seedFile('Порт.json', '{ "name": "Порт"');

    const refused = await startChat('Порт.json');

    expect(refused.statusCode).toBe(404);
    expect(ApiProblemSchema.parse(refused.json()).code).toBe('scenario_not_found');
  });

  it('a chat whose scenario file was damaged later still gets its prompt, without the scenario', async () => {
    await seedFile('Порт.json', JSON.stringify({ content: 'Маяк погас.', name: 'Порт' }));
    const { chat } = CreateChatResponseSchema.parse((await startChat('Порт.json')).json());
    const previewPrompt = () =>
      api().app.inject({
        method: 'POST',
        url: '/api/generation/chat-reply-preview',
        payload: { chatId: chat.id, draftUserMessage: 'Привет' },
      });
    expect((await previewPrompt()).body).toContain('Маяк погас.');

    await seedFile('Порт.json', 'null');
    const preview = await previewPrompt();

    expect(preview.statusCode).toBe(200);
    expect(preview.body).not.toContain('Маяк погас.');
  });

  it.runIf(process.platform === 'win32')(
    'an id that differs from the file name only in letter case opens the file and binds a chat to that id',
    async () => {
      await seedFile('Порт.json', JSON.stringify({ content: '', firstMessage: 'Кто здесь?', name: 'Порт' }));

      const read = await api().app.inject({ method: 'GET', url: scenarioUrl('порт.JSON') });
      const { chat } = CreateChatResponseSchema.parse((await startChat('порт.JSON')).json());

      expect(ScenarioDetailResponseSchema.parse(read.json()).scenario).toMatchObject({ id: 'порт.JSON', name: 'Порт' });
      expect(chat).toMatchObject({
        lastMessagePreview: 'Кто здесь?',
        scenarioId: 'порт.JSON',
        scenarioName: 'Порт',
      });
      expect(await listedIds()).toEqual(['Порт.json']);
    },
  );
});

describe('scenario routes: importing a file', () => {
  const api = useTestApi();

  const directory = (): string => path.join(api().dataRoot, 'scenarios');
  const storedFile = async (id: string): Promise<unknown> =>
    JSON.parse(await fs.readFile(path.join(directory(), id), 'utf8')) as unknown;

  const importBytes = (bytes: Buffer, fileName: string) =>
    api().app.inject({
      method: 'POST',
      payload: { contentBase64: bytes.toString('base64'), fileName },
      url: '/api/scenarios/import',
    });

  async function importContent(content: object, fileName: string): Promise<ScenarioDetailDto> {
    const response = await importBytes(Buffer.from(JSON.stringify(content), 'utf8'), fileName);
    expect(response.statusCode, response.body).toBe(201);
    return ScenarioDetailResponseSchema.parse(response.json()).scenario;
  }

  async function readScenario(id: string): Promise<ScenarioDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/scenarios/${encodeURIComponent(id)}` });
    expect(response.statusCode, response.body).toBe(200);
    return ScenarioDetailResponseSchema.parse(response.json()).scenario;
  }

  it('reads a scenario as the same file in the data folder, and keeps the fields it does not know', async () => {
    const content = { content: 'Ночь в гавани.', firstMessage: 'Кто здесь?', mood: { туман: true }, tags: ['море', 7] };

    const imported = await importContent(content, 'Ночная гавань.json');
    await fs.writeFile(path.join(directory(), 'Ночная гавань.json'), JSON.stringify(content), 'utf8');

    expect(imported).toMatchObject({ id: 'Ночная_гавань.json', name: 'Ночная гавань', tags: ['море'] });
    const { createdAt, id, updatedAt } = imported;
    expect({ ...(await readScenario('Ночная гавань.json')), createdAt, id, updatedAt }).toEqual(imported);
    expect(await readScenario(imported.id)).toEqual(imported);
    expect(await storedFile(imported.id)).toEqual({ ...content, createdAt, name: 'Ночная гавань', updatedAt });
  });

  it('keeps a scenario over the save limits, and a greeting whose template a save would refuse', async () => {
    const content = {
      content: 'ё'.repeat(SCENARIO_FIELD_MAX_LENGTH.content + 1),
      firstMessage: 'Привет, {{#if user}}путник',
      name: 'Порт',
    };

    const imported = await importContent(content, 'Порт.json');

    expect(imported).toMatchObject(content);
    expect(await readScenario(imported.id)).toEqual(imported);
  });

  it('makes two scenarios of one file imported twice at once', async () => {
    const twice = [importContent({ content: '' }, 'Мой порт.json'), importContent({ content: '' }, 'Мой порт.json')];

    const [first, second] = await Promise.all(twice);

    expect(first?.id).not.toBe(second?.id);
    expect([first?.name, second?.name]).toEqual(['Мой порт', 'Мой порт']);
    expect((await fs.readdir(directory())).sort()).toEqual([first?.id, second?.id].sort());
  });

  it('takes a file at the import size limit', async () => {
    const wrapper = JSON.stringify({ content: '' });
    const bytes = Buffer.from(
      JSON.stringify({ content: 'a'.repeat(LIBRARY_IMPORT_MAX_BYTES - wrapper.length) }),
      'utf8',
    );
    expect(bytes).toHaveLength(LIBRARY_IMPORT_MAX_BYTES);

    expect((await importBytes(bytes, 'Большой.json')).statusCode).toBe(201);
  });

  it.each([
    ['empty', Buffer.alloc(0), 'Файл пуст.'],
    ['not UTF-8', Buffer.from('{ "name": "\xCC\xFB\xF1" }', 'latin1'), 'Файл не в кодировке UTF-8.'],
    ['cut off', Buffer.from('{ "name": "Мыс"', 'utf8'), 'Файл не является JSON.'],
    ['null', Buffer.from('null', 'utf8'), 'Файл сценария должен содержать JSON-объект.'],
    ['a list', Buffer.from('[1, 2, 3]', 'utf8'), 'Файл сценария должен содержать JSON-объект.'],
    [
      'nested as deep as its size allows',
      Buffer.from(`{"tags":${'['.repeat(3_000_000)}${']'.repeat(3_000_000)}}`, 'utf8'),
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
    expect(ApiProblemSchema.parse(response.json())).toEqual({ code: 'invalid_scenario_file', message });
    await expect(fs.access(directory())).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
