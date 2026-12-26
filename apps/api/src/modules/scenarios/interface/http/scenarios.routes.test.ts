import fs from 'node:fs/promises';
import path from 'node:path';

import { CreateChatResponseSchema } from '@immersion/contracts/chats';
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
