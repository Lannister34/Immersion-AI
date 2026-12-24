import fs from 'node:fs/promises';
import path from 'node:path';

import { ApiProblemSchema } from '@immersion/contracts/problems';
import {
  type LibraryPromptDetailDto,
  LibraryPromptDetailResponseSchema,
  LibraryPromptListResponseSchema,
  type LibraryPromptSummaryDto,
} from '@immersion/contracts/prompt-library';
import { describe, expect, it } from 'vitest';

import { useTestApi } from '../../../../test-support/use-test-api.js';
import { libraryPromptRevision } from '../../application/library-prompt-revision.js';

const BUILT_IN_ID = 'builtin-game-master-by-image';
const EMOJI = '\u{1F409}';

describe('prompt library routes', () => {
  const api = useTestApi();

  const promptUrl = (id: string): string => `/api/prompt-library/${encodeURIComponent(id)}`;
  const promptsDirectory = (): string => path.join(api().dataRoot, 'prompts');

  async function createPrompt(name: string, text = `Текст: ${name}`): Promise<LibraryPromptDetailDto> {
    const response = await api().app.inject({ method: 'POST', url: '/api/prompt-library', payload: { name, text } });
    expect(response.statusCode).toBe(201);
    return LibraryPromptDetailResponseSchema.parse(response.json()).prompt;
  }

  async function listPrompts(): Promise<LibraryPromptSummaryDto[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/prompt-library' });
    expect(response.statusCode).toBe(200);
    return LibraryPromptListResponseSchema.parse(response.json()).items;
  }

  async function readPrompt(id: string): Promise<LibraryPromptDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: promptUrl(id) });
    expect(response.statusCode).toBe(200);
    return LibraryPromptDetailResponseSchema.parse(response.json()).prompt;
  }

  function updatePrompt(id: string, payload: Record<string, unknown>) {
    return api().app.inject({ method: 'PUT', url: promptUrl(id), payload });
  }

  function problemCode(body: unknown): string {
    return ApiProblemSchema.parse(body).code;
  }

  async function writePromptFile(fileName: string, content: string): Promise<void> {
    await fs.mkdir(promptsDirectory(), { recursive: true });
    await fs.writeFile(path.join(promptsDirectory(), fileName), content, 'utf8');
  }

  async function readPromptFile(fileName: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(path.join(promptsDirectory(), fileName), 'utf8'));
  }

  it('lists the built-in game master first, with its text, and an empty folder adds nothing', async () => {
    const items = await listPrompts();

    expect(items).toEqual([
      expect.objectContaining({ builtIn: true, id: BUILT_IN_ID, name: 'Гейм-мастер по картинке', updatedAt: null }),
    ]);
    const builtIn = await readPrompt(BUILT_IN_ID);
    expect(builtIn.text).toContain('{{user}}');
    expect(builtIn.text).not.toContain('{{char}}');
    expect(builtIn.revision).toBe(libraryPromptRevision(builtIn.text));
  });

  it('refuses to change or delete the built-in prompt and writes nothing', async () => {
    const builtIn = await readPrompt(BUILT_IN_ID);

    const changed = await updatePrompt(BUILT_IN_ID, { expectedRevision: '0000000000000000', text: 'Другой текст' });
    const deleted = await api().app.inject({ method: 'DELETE', url: promptUrl(BUILT_IN_ID) });

    expect([changed.statusCode, deleted.statusCode]).toEqual([409, 409]);
    expect([problemCode(changed.json()), problemCode(deleted.json())]).toEqual([
      'library_prompt_read_only',
      'library_prompt_read_only',
    ]);
    expect(await readPrompt(BUILT_IN_ID)).toEqual(builtIn);
    await expect(fs.readdir(promptsDirectory())).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('creates, lists, renames, edits and deletes a prompt stored as a file named after it', async () => {
    const created = await createPrompt('Ведущий', 'Веди игру для {{user}}.');

    expect(created).toMatchObject({
      builtIn: false,
      id: 'Ведущий.json',
      name: 'Ведущий',
      text: 'Веди игру для {{user}}.',
    });
    expect(await readPromptFile('Ведущий.json')).toEqual({
      createdAt: created.createdAt,
      name: 'Ведущий',
      text: 'Веди игру для {{user}}.',
      updatedAt: created.updatedAt,
    });
    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID, 'Ведущий.json']);

    const renamed = await updatePrompt(created.id, {
      expectedRevision: created.revision,
      name: 'Мастер',
      text: created.text,
    });
    expect(renamed.statusCode).toBe(200);
    expect(LibraryPromptDetailResponseSchema.parse(renamed.json()).prompt).toMatchObject({
      id: 'Ведущий.json',
      name: 'Мастер',
      revision: created.revision,
    });

    const edited = await updatePrompt(created.id, { expectedRevision: created.revision, text: 'Новый текст.' });
    expect(LibraryPromptDetailResponseSchema.parse(edited.json()).prompt).toMatchObject({
      name: 'Мастер',
      revision: libraryPromptRevision('Новый текст.'),
      text: 'Новый текст.',
    });

    expect((await api().app.inject({ method: 'DELETE', url: promptUrl(created.id) })).statusCode).toBe(204);
    expect((await api().app.inject({ method: 'GET', url: promptUrl(created.id) })).statusCode).toBe(404);
    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID]);
  });

  it('takes a name at its 200-character limit and refuses one character more', async () => {
    const longest = 'Я'.repeat(200);

    const created = await createPrompt(longest);
    const tooLong = await api().app.inject({
      method: 'POST',
      url: '/api/prompt-library',
      payload: { name: `${longest}я`, text: 'Текст' },
    });

    expect(created.id).toBe(`${'Я'.repeat(80)}.json`);
    expect(await readPrompt(created.id)).toMatchObject({ name: longest });
    expect(tooLong.statusCode).toBe(400);
  });

  it('round-trips a name of four-byte characters and one that differs only in letter case', async () => {
    const emoji = await createPrompt(EMOJI.repeat(90));
    const upper = await createPrompt('Mr.');
    const lower = await createPrompt('mr.');

    expect(emoji.id).toBe(`${EMOJI.repeat(50)}.json`);
    expect(await readPrompt(emoji.id)).toMatchObject({ name: EMOJI.repeat(90) });
    expect(lower.id).not.toBe(upper.id);
    expect(await readPrompt(upper.id)).toMatchObject({ name: 'Mr.', text: 'Текст: Mr.' });
    expect(await readPrompt(lower.id)).toMatchObject({ name: 'mr.', text: 'Текст: mr.' });
  });

  it('refuses a blank text and one over 20000 characters, and takes exactly 20000', async () => {
    const blank = await api().app.inject({
      method: 'POST',
      url: '/api/prompt-library',
      payload: { name: 'Пустой', text: ' \n ' },
    });
    const over = await api().app.inject({
      method: 'POST',
      url: '/api/prompt-library',
      payload: { name: 'Длинный', text: 'ы'.repeat(20_001) },
    });

    expect([blank.statusCode, over.statusCode]).toEqual([400, 400]);
    expect((await createPrompt('Предельный', 'ы'.repeat(20_000))).text).toHaveLength(20_000);
  });

  it('saves with the revision it was based on and refuses a stale one without writing', async () => {
    const created = await createPrompt('Ведущий', 'Первая версия.');
    const fromChat = await updatePrompt(created.id, { expectedRevision: created.revision, text: 'Вторая версия.' });
    expect(fromChat.statusCode).toBe(200);

    const stale = await updatePrompt(created.id, { expectedRevision: created.revision, text: 'Устаревшая правка.' });

    expect(stale.statusCode).toBe(409);
    expect(problemCode(stale.json())).toBe('library_prompt_conflict');
    expect(await readPrompt(created.id)).toMatchObject({ text: 'Вторая версия.' });

    const overwrite = await updatePrompt(created.id, {
      expectedRevision: libraryPromptRevision('Вторая версия.'),
      text: 'Третья версия.',
    });
    expect(overwrite.statusCode).toBe(200);
  });

  it('lets exactly one of two concurrent saves from the same revision through', async () => {
    const created = await createPrompt('Ведущий', 'Исходный текст.');

    const results = await Promise.all([
      updatePrompt(created.id, { expectedRevision: created.revision, text: 'Правка из первого чата.' }),
      updatePrompt(created.id, { expectedRevision: created.revision, text: 'Правка из второго чата.' }),
    ]);

    expect(results.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const winner = results.find((response) => response.statusCode === 200);
    expect(await readPrompt(created.id)).toEqual(LibraryPromptDetailResponseSchema.parse(winner?.json()).prompt);
  });

  it('two concurrent creates of one name keep both prompts', async () => {
    const [first, second] = await Promise.all([createPrompt('Эля', 'Один.'), createPrompt('Эля', 'Два.')]);

    expect(first.id).not.toBe(second.id);
    expect(await readPrompt(first.id)).toMatchObject({ name: 'Эля', text: 'Один.' });
    expect(await readPrompt(second.id)).toMatchObject({ name: 'Эля', text: 'Два.' });
    expect((await fs.readdir(promptsDirectory())).sort()).toEqual([first.id, second.id].sort());
  });

  it('never replaces a file that appeared on disk after the list was read', async () => {
    const byHand = JSON.stringify({ name: 'Эля', text: 'Написано вручную.' });
    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID]);
    await writePromptFile('Эля.json', byHand);

    const created = await createPrompt('Эля', 'Из приложения.');

    expect(created.id).toMatch(/^Эля-[0-9a-f]{8}\.json$/);
    expect(await fs.readFile(path.join(promptsDirectory(), 'Эля.json'), 'utf8')).toBe(byHand);
    expect(await readPrompt(created.id)).toMatchObject({ name: 'Эля', text: 'Из приложения.' });
    expect((await listPrompts()).map((item) => item.id).sort()).toEqual([BUILT_IN_ID, 'Эля.json', created.id].sort());
  });

  it('refuses a save based on a deleted prompt after another one is created under the same name', async () => {
    const original = await createPrompt('Ведущий', 'Старый ведущий.');
    await api().app.inject({ method: 'DELETE', url: promptUrl(original.id) });
    const recreated = await createPrompt('Ведущий', 'Совсем другой промпт.');

    const stale = await updatePrompt(original.id, { expectedRevision: original.revision, text: 'Правка из чата.' });

    expect(recreated.id).toBe(original.id);
    expect(stale.statusCode).toBe(409);
    expect(await readPrompt(recreated.id)).toMatchObject({ text: 'Совсем другой промпт.' });
  });

  it('answers 404 to saving or deleting a prompt that is not there', async () => {
    const saved = await updatePrompt('Пропавший.json', { expectedRevision: '0000000000000000', text: 'Текст' });
    const deleted = await api().app.inject({ method: 'DELETE', url: promptUrl('Пропавший.json') });
    const notAFile = await api().app.inject({ method: 'GET', url: promptUrl('Пропавший') });

    expect([saved.statusCode, deleted.statusCode, notAFile.statusCode]).toEqual([404, 404, 404]);
    expect(problemCode(saved.json())).toBe('library_prompt_not_found');
  });

  it('refuses ids that leave the prompts folder and leaves the file outside it alone', async () => {
    const outside = path.join(api().dataRoot, 'escape.json');
    const original = JSON.stringify({ name: 'Снаружи', text: 'Не трогать.' });
    await fs.writeFile(outside, original, 'utf8');
    await fs.mkdir(promptsDirectory(), { recursive: true });

    const statuses: Record<string, number[]> = {};
    for (const id of ['..', '../escape.json', '..\\escape.json', 'sub/escape.json']) {
      const read = await api().app.inject({ method: 'GET', url: promptUrl(id) });
      const saved = await updatePrompt(id, { expectedRevision: '0000000000000000', text: 'Перезапись' });
      const deleted = await api().app.inject({ method: 'DELETE', url: promptUrl(id) });
      statuses[id] = [read.statusCode, saved.statusCode, deleted.statusCode];
    }

    expect(statuses).toEqual({
      '..': [404, 404, 404],
      '../escape.json': [400, 400, 400],
      '..\\escape.json': [400, 400, 400],
      'sub/escape.json': [400, 400, 400],
    });
    expect(await fs.readFile(outside, 'utf8')).toBe(original);
  });

  it('skips a malformed file in the list with one warning, refuses to overwrite it and still deletes it', async () => {
    await writePromptFile('Сломанный.json', '{ "name": "Сломанный", "text": ');
    await writePromptFile('Без текста.json', JSON.stringify({ name: 'Без текста' }));
    await createPrompt('Целый');

    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID, 'Целый.json']);
    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID, 'Целый.json']);
    const warnedFiles = api()
      .logs.lines.filter((line) => line.level === 'warn')
      .map((line) => line.fileName);
    expect(warnedFiles.sort()).toEqual(['Без текста.json', 'Сломанный.json'].sort());
    const read = await api().app.inject({ method: 'GET', url: promptUrl('Сломанный.json') });
    expect(read.statusCode).toBe(500);
    expect(problemCode(read.json())).toBe('library_prompt_unreadable');

    const overwrite = await updatePrompt('Сломанный.json', {
      expectedRevision: '0000000000000000',
      text: 'Новый текст',
    });
    expect(overwrite.statusCode).toBe(500);
    expect(problemCode(overwrite.json())).toBe('library_prompt_unreadable');
    expect(await fs.readFile(path.join(promptsDirectory(), 'Сломанный.json'), 'utf8')).toBe(
      '{ "name": "Сломанный", "text": ',
    );

    expect((await api().app.inject({ method: 'DELETE', url: promptUrl('Сломанный.json') })).statusCode).toBe(204);
  });

  it('reads a file written by hand, naming it after the file, and keeps fields it does not know on save', async () => {
    await writePromptFile('Рукописный.json', JSON.stringify({ keepWorldNotes: true, text: 'Написано вручную.' }));

    const read = await readPrompt('Рукописный.json');
    expect(read).toMatchObject({
      createdAt: null,
      name: 'Рукописный',
      revision: libraryPromptRevision('Написано вручную.'),
    });

    const saved = await updatePrompt('Рукописный.json', { expectedRevision: read.revision, text: 'Исправлено.' });
    expect(saved.statusCode).toBe(200);
    expect(await readPromptFile('Рукописный.json')).toMatchObject({
      keepWorldNotes: true,
      name: 'Рукописный',
      text: 'Исправлено.',
    });
  });

  it('keeps the world notes flag: off by default, kept when an update leaves it out, changed when it names it', async () => {
    const plain = await createPrompt('Простой');
    const created = await api().app.inject({
      method: 'POST',
      url: '/api/prompt-library',
      payload: { keepWorldNotes: true, name: 'Летописец', text: 'Помни мир.' },
    });
    const keeper = LibraryPromptDetailResponseSchema.parse(created.json()).prompt;

    const renamed = await updatePrompt(keeper.id, { expectedRevision: keeper.revision, text: 'Помни мир всегда.' });
    const afterRename = await readPrompt(keeper.id);
    const switchedOff = await updatePrompt(keeper.id, {
      expectedRevision: afterRename.revision,
      keepWorldNotes: false,
      text: afterRename.text,
    });

    expect(plain.keepWorldNotes).toBe(false);
    expect(keeper.keepWorldNotes).toBe(true);
    expect(renamed.statusCode).toBe(200);
    expect(afterRename.keepWorldNotes).toBe(true);
    expect(switchedOff.statusCode).toBe(200);
    expect(await readPromptFile(keeper.id)).not.toHaveProperty('keepWorldNotes');
    expect((await listPrompts()).map((item) => [item.name, item.keepWorldNotes])).toEqual([
      ['Гейм-мастер по картинке', true],
      ['Летописец', false],
      ['Простой', false],
    ]);
  });

  it('notices a text changed by hand on disk as a new revision', async () => {
    const created = await createPrompt('Ведущий', 'Из приложения.');
    await writePromptFile('Ведущий.json', JSON.stringify({ name: 'Ведущий', text: 'Изменено в файле.' }));

    const stale = await updatePrompt(created.id, { expectedRevision: created.revision, text: 'Правка из чата.' });

    expect(stale.statusCode).toBe(409);
    expect((await readPrompt(created.id)).revision).toBe(libraryPromptRevision('Изменено в файле.'));
  });

  it('refuses an update that names no revision and leaves the stored prompt alone', async () => {
    const created = await createPrompt('Ведущий', 'Первая версия.');

    const blind = await updatePrompt(created.id, { text: 'Правка вслепую.' });

    expect(blind.statusCode).toBe(400);
    expect((await readPrompt(created.id)).text).toBe('Первая версия.');
  });

  it('skips a stored prompt whose text is over the limit and lists the rest newest first', async () => {
    await writePromptFile('Огромный.json', JSON.stringify({ name: 'Огромный', text: 'ы'.repeat(20_001) }));
    await writePromptFile(
      'Старый.json',
      JSON.stringify({ name: 'Старый', text: 'Текст.', updatedAt: '2026-01-01T00:00:00.000Z' }),
    );
    await writePromptFile(
      'Новый.json',
      JSON.stringify({ name: 'Новый', text: 'Текст.', updatedAt: '2026-06-01T00:00:00.000Z' }),
    );

    expect((await listPrompts()).map((item) => item.id)).toEqual([BUILT_IN_ID, 'Новый.json', 'Старый.json']);
    expect(
      api()
        .logs.lines.filter((line) => line.level === 'warn')
        .map((line) => line.fileName),
    ).toEqual(['Огромный.json']);
  });

  it('logs a read of a malformed stored prompt as an error', async () => {
    await writePromptFile('Сломанный.json', '[]');

    const read = await api().app.inject({ method: 'GET', url: promptUrl('Сломанный.json') });

    expect(read.statusCode).toBe(500);
    expect(api().logs.lines).toContainEqual(
      expect.objectContaining({ code: 'library_prompt_unreadable', level: 'error' }),
    );
  });
});
