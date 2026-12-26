import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type CharacterDetailDto,
  CharacterDetailResponseSchema,
  CharacterListResponseSchema,
  characterAvatarUrl,
} from '@immersion/contracts/characters';
import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { describe, expect, it } from 'vitest';

import { buildCharacterCardPng } from '../../../../test-support/character-card-png.js';
import { buildPng } from '../../../../test-support/png-image.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const EMOJI = '\u{1F409}';
const PAYLOADS_THAT_ARE_NOT_OBJECTS = [{ payload: null }, { payload: [] }, { payload: 42 }, { payload: 'Эмбер' }];

async function foldsCase(directory: string, existingFileName: string): Promise<boolean> {
  try {
    await fs.access(path.join(directory, existingFileName.toUpperCase()));
    return true;
  } catch {
    return false;
  }
}

describe('character routes: file names as ids', () => {
  const api = useTestApi();

  const characterUrl = (id: string): string => `/api/characters/${encodeURIComponent(id)}`;
  const charactersDirectory = (): string => path.join(api().dataRoot, 'characters');

  async function createCharacter(name: string, description = `Текст: ${name}`): Promise<CharacterDetailDto> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/characters',
      payload: { description, name },
    });
    expect(response.statusCode).toBe(201);
    return CharacterDetailResponseSchema.parse(response.json()).character;
  }

  async function listedIds(): Promise<string[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/characters' });
    expect(response.statusCode).toBe(200);
    return CharacterListResponseSchema.parse(response.json()).items.map((item) => item.id);
  }

  async function readCharacter(id: string): Promise<CharacterDetailDto> {
    const response = await api().app.inject({ method: 'GET', url: characterUrl(id) });
    expect(response.statusCode).toBe(200);
    return CharacterDetailResponseSchema.parse(response.json()).character;
  }

  async function writeCharacterFile(fileName: string, name: string): Promise<void> {
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(path.join(charactersDirectory(), fileName), JSON.stringify({ name }), 'utf8');
  }

  it('a name ending in a dot round-trips through create, list, get and delete', async () => {
    const created = await createCharacter('Mr.');

    expect(created.id).toBe('Mr.json');
    expect(await listedIds()).toEqual(['Mr.json']);
    expect(await readCharacter(created.id)).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: characterUrl(created.id) })).statusCode).toBe(204);
    expect(await listedIds()).toEqual([]);
  });

  it('a file already named Mr..json on disk is listed, opened and deleted', async () => {
    await writeCharacterFile('Mr..json', 'Mr.');

    expect(await listedIds()).toEqual(['Mr..json']);
    expect(await readCharacter('Mr..json')).toMatchObject({ name: 'Mr.' });
    expect((await api().app.inject({ method: 'DELETE', url: characterUrl('Mr..json') })).statusCode).toBe(204);
    expect(await fs.readdir(charactersDirectory())).toEqual([]);
  });

  it('a file whose name is exactly 200 characters is listed, opened, saved and deleted', async () => {
    const id = `${'a'.repeat(195)}.json`;
    await writeCharacterFile(id, 'На пределе');

    expect(await listedIds()).toEqual([id]);
    expect(await readCharacter(id)).toMatchObject({ name: 'На пределе' });
    const saved = await api().app.inject({
      method: 'PUT',
      url: characterUrl(id),
      payload: { name: 'На пределе' },
    });
    expect(saved.statusCode).toBe(200);
    expect((await api().app.inject({ method: 'DELETE', url: characterUrl(id) })).statusCode).toBe(204);
  });

  it('a file whose name is longer than 200 characters is skipped and warned once across two lists', async () => {
    const longName = `${'a'.repeat(196)}.json`;
    await writeCharacterFile(longName, 'Длинное имя');
    await writeCharacterFile('Обычный.json', 'Обычный');

    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([
      expect.objectContaining({ fileName: longName }),
    ]);
  });

  it('a hidden file is skipped without a warning', async () => {
    await writeCharacterFile('.hidden.json', 'Скрытый');

    expect(await listedIds()).toEqual([]);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([]);
  });

  it('two names that differ only in letter case never overwrite each other', async () => {
    const upper = await createCharacter('Mr.');
    const lower = await createCharacter('mr.');

    expect(lower.id).not.toBe(upper.id);
    expect(await readCharacter(upper.id)).toMatchObject({ description: 'Текст: Mr.', name: 'Mr.' });
    expect(await readCharacter(lower.id)).toMatchObject({ description: 'Текст: mr.', name: 'mr.' });
  });

  it('a Windows device name gets a prefix, so the file is never the device', async () => {
    const device = await createCharacter('CON');
    const deviceWithExtension = await createCharacter('con.v2');

    expect(device.id).toBe('_CON.json');
    expect(deviceWithExtension.id).toBe('_con.v2.json');
    expect(await readCharacter(device.id)).toMatchObject({ name: 'CON' });
  });

  it('a name of four-byte characters is cut to fit the file system and round-trips', async () => {
    const created = await createCharacter(EMOJI.repeat(90));

    expect(created.id).toBe(`${EMOJI.repeat(50)}.json`);
    expect(await readCharacter(created.id)).toMatchObject({ name: EMOJI.repeat(90) });
  });

  it('a legacy PNG whose card id would exceed 200 characters is skipped and the list loads', async () => {
    const longImage = `${'a'.repeat(197)}.png`;
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(
      path.join(charactersDirectory(), longImage),
      buildCharacterCardPng({ data: { name: 'Длинная карточка' }, spec: 'chara_card_v2' }),
    );
    await writeCharacterFile('Обычный.json', 'Обычный');

    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await fs.readdir(charactersDirectory())).toEqual(expect.arrayContaining([longImage, 'Обычный.json']));
    expect(await fs.readdir(charactersDirectory())).toHaveLength(2);
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([
      expect.objectContaining({ fileName: longImage }),
    ]);
  });

  it.each(
    PAYLOADS_THAT_ARE_NOT_OBJECTS,
  )('a legacy PNG whose card payload is $payload leaves the character list loading', async ({ payload }) => {
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(path.join(charactersDirectory(), 'Сломанная.png'), buildCharacterCardPng(payload));
    await writeCharacterFile('Обычный.json', 'Обычный');

    expect(await listedIds()).toEqual(['Обычный.json']);
    expect(await readCharacter('Обычный.json')).toMatchObject({ name: 'Обычный' });
    expect((await fs.readdir(charactersDirectory())).sort()).toEqual(['Обычный.json', 'Сломанная.png'].sort());
  });

  it.each(
    PAYLOADS_THAT_ARE_NOT_OBJECTS,
  )('importing a card whose payload is $payload answers 400 invalid_character_card', async ({ payload }) => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/characters/import',
      payload: { contentBase64: buildCharacterCardPng(payload).toString('base64'), fileName: 'Сломанная.png' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: 'invalid_character_card',
      message: 'В карточке нет данных персонажа.',
    });
    expect(await listedIds()).toEqual([]);
  });

  it('importing an empty file answers 400 and says in Russian that it is empty', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/characters/import',
      payload: { contentBase64: '', fileName: 'Пусто.png' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ code: 'invalid_character_card', message: 'Загруженный файл пуст.' });
    expect(await listedIds()).toEqual([]);
  });

  it('an imported card without a name is called Импортированный персонаж, and so is its file', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/characters/import',
      payload: {
        contentBase64: buildCharacterCardPng({ data: { name: '   ' }, spec: 'chara_card_v2' }).toString('base64'),
        fileName: 'card.png',
      },
    });

    expect(response.statusCode).toBe(201);
    const { character } = CharacterDetailResponseSchema.parse(response.json());
    expect(character.name).toBe('Импортированный персонаж');
    expect(await readCharacter('Импортированный_персонаж.json')).toEqual(character);
  });

  it('two concurrent creates of one name keep both entities', async () => {
    const [first, second] = await Promise.all([createCharacter('Эля', 'первая'), createCharacter('Эля', 'вторая')]);

    expect(first.id).not.toBe(second.id);
    expect(await readCharacter(first.id)).toMatchObject({ description: 'первая', name: 'Эля' });
    expect(await readCharacter(second.id)).toMatchObject({ description: 'вторая', name: 'Эля' });
    expect((await listedIds()).sort()).toEqual([first.id, second.id].sort());
  });

  it('the first create into a data root without the directory succeeds', async () => {
    await expect(fs.access(charactersDirectory())).rejects.toMatchObject({ code: 'ENOENT' });

    const created = await createCharacter('Эля');

    expect(created.id).toBe('Эля.json');
    expect(await fs.readdir(charactersDirectory())).toEqual(['Эля.json']);
  });

  it('the legacy PNG migration never overwrites a JSON card whose name differs only by case', async () => {
    const edited = `${JSON.stringify({ description: 'Отредактировано', name: 'Alice' }, null, 2)}\n`;
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(path.join(charactersDirectory(), 'alice.json'), edited, 'utf8');
    await fs.writeFile(
      path.join(charactersDirectory(), 'Alice.png'),
      buildCharacterCardPng({ data: { description: 'Из картинки', name: 'Alice' }, spec: 'chara_card_v2' }),
    );

    const firstList = await listedIds();
    const secondList = await listedIds();

    await expect(fs.readFile(path.join(charactersDirectory(), 'alice.json'), 'utf8')).resolves.toBe(edited);
    expect([...secondList].sort()).toEqual([...firstList].sort());
    if (await foldsCase(charactersDirectory(), 'alice.json')) {
      expect(firstList).toEqual(['alice.json']);
      expect((await fs.readdir(charactersDirectory())).sort()).toEqual(['Alice.png', 'alice.json'].sort());
    } else {
      expect([...firstList].sort()).toEqual(['Alice.json', 'alice.json'].sort());
      expect(await readCharacter('Alice.json')).toMatchObject({ description: 'Из картинки' });
      expect((await fs.readdir(charactersDirectory())).sort()).toEqual(
        ['Alice.json', 'Alice.png', 'alice.json'].sort(),
      );
    }
  });
});

describe('character routes: cards and avatars', () => {
  const api = useTestApi();

  const characterUrl = (id: string): string => `/api/characters/${encodeURIComponent(id)}`;
  const charactersDirectory = (): string => path.join(api().dataRoot, 'characters');

  async function writeStoredFile(fileName: string, content: string | Buffer): Promise<void> {
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(path.join(charactersDirectory(), fileName), content);
  }

  async function storedFileNames(): Promise<string[]> {
    return (await fs.readdir(charactersDirectory())).sort();
  }

  it.each([
    ['cut-off JSON', '{ "name": "Ирис", "tags": ['],
    ['JSON null', 'null'],
    ['a bare JSON string', '"Ирис"'],
    ['a top-level list', '[{ "name": "Ирис" }]'],
    ['text that is not UTF-8', Buffer.from('7b226e616d65223a22c8f0e8f1227d', 'hex')],
  ])('a card holding %s is not listed and answers a logged 500 to a read, a save and an upload', async (_case, content) => {
    await writeStoredFile('Ирис.json', content);
    const upload = { contentBase64: buildPng().toString('base64'), mimeType: 'image/png' };

    const list = await api().app.inject({ method: 'GET', url: '/api/characters' });
    expect(CharacterListResponseSchema.parse(list.json()).items).toEqual([]);

    const refused = [
      await api().app.inject({ method: 'GET', url: characterUrl('Ирис.json') }),
      await api().app.inject({ method: 'PUT', url: characterUrl('Ирис.json'), payload: { name: 'Замена' } }),
      await api().app.inject({ method: 'PUT', url: `${characterUrl('Ирис.json')}/avatar`, payload: upload }),
    ];

    for (const response of refused) {
      expect(response.statusCode).toBe(500);
      expect(ApiProblemSchema.parse(response.json()).code).toBe('character_unreadable');
    }
    const errors = api().logs.lines.filter((line) => line.level === 'error');
    expect(errors.map((line) => line.code)).toEqual(refused.map(() => 'character_unreadable'));
    expect(await storedFileNames()).toEqual(['Ирис.json']);
    expect(await fs.readFile(path.join(charactersDirectory(), 'Ирис.json'))).toEqual(Buffer.from(content));
  });

  it('the avatar of a damaged card is served and deleted, and the card is then deleted', async () => {
    await writeStoredFile('Сломанный.json', '{');
    await writeStoredFile('Сломанный.webp', 'image');
    const avatarUrl = `${characterUrl('Сломанный.json')}/avatar`;

    const avatar = await api().app.inject({ method: 'GET', url: avatarUrl });
    expect(avatar.statusCode).toBe(200);
    expect(avatar.body).toBe('image');
    expect((await api().app.inject({ method: 'DELETE', url: avatarUrl })).statusCode).toBe(204);
    expect((await api().app.inject({ method: 'GET', url: avatarUrl })).json()).toMatchObject({
      code: 'avatar_not_found',
    });
    expect(await storedFileNames()).toEqual(['Сломанный.json']);

    expect((await api().app.inject({ method: 'DELETE', url: characterUrl('Сломанный.json') })).statusCode).toBe(204);
    expect(await storedFileNames()).toEqual([]);
  });

  it.runIf(process.platform === 'win32')(
    'an id that differs from the file name only in letter case opens, saves and deletes the card',
    async () => {
      await writeStoredFile('Ирис.json', JSON.stringify({ name: 'Ирис' }));

      const read = await api().app.inject({ method: 'GET', url: characterUrl('ирис.JSON') });
      expect(CharacterDetailResponseSchema.parse(read.json()).character).toMatchObject({
        id: 'ирис.JSON',
        name: 'Ирис',
      });
      const saved = await api().app.inject({
        method: 'PUT',
        url: characterUrl('ирис.JSON'),
        payload: { name: 'Ирис II' },
      });
      expect(saved.statusCode).toBe(200);
      const list = await api().app.inject({ method: 'GET', url: '/api/characters' });
      expect(CharacterListResponseSchema.parse(list.json()).items).toHaveLength(1);

      expect((await api().app.inject({ method: 'DELETE', url: characterUrl('ирис.JSON') })).statusCode).toBe(204);
      expect(await storedFileNames()).toEqual([]);
    },
  );

  it('a save answers with the submitted fields and the avatar the card already has', async () => {
    await writeStoredFile('Ирис.json', JSON.stringify({ createdAt: '2026-11-01T10:00:00.000Z', name: 'Ирис' }));
    await writeStoredFile('Ирис.webp', 'image');

    const saved = await api().app.inject({
      method: 'PUT',
      url: characterUrl('Ирис.json'),
      payload: { description: '  ', name: 'Ирис II', tags: ['маг'] },
    });

    expect(saved.statusCode).toBe(200);
    const { character } = CharacterDetailResponseSchema.parse(saved.json());
    expect(character).toMatchObject({
      createdAt: '2026-11-01T10:00:00.000Z',
      description: '  ',
      id: 'Ирис.json',
      name: 'Ирис II',
      tags: ['маг'],
    });
    expect(character.avatarUrl).not.toBeNull();
  });

  it('deleting a card deletes its avatar, and deleting a missing card leaves the image alone', async () => {
    await writeStoredFile('Ирис.json', JSON.stringify({ name: 'Ирис' }));
    await writeStoredFile('Ирис.webp', 'image');
    await writeStoredFile('Чужая.webp', 'image');

    expect((await api().app.inject({ method: 'DELETE', url: characterUrl('Ирис.json') })).statusCode).toBe(204);
    expect((await api().app.inject({ method: 'DELETE', url: characterUrl('Чужая.json') })).statusCode).toBe(404);
    expect(await storedFileNames()).toEqual(['Чужая.webp']);
  });
});

describe('character routes: cards of chats', () => {
  const api = useTestApi();

  async function writeCard(content: string): Promise<void> {
    await fs.mkdir(path.join(api().dataRoot, 'characters'), { recursive: true });
    await fs.writeFile(path.join(api().dataRoot, 'characters', 'Ирис.json'), content);
  }

  const startChat = (characterId: string) =>
    api().app.inject({ method: 'POST', url: '/api/chats', payload: { characterId } });

  async function startedChatId(): Promise<string> {
    return CreateChatResponseSchema.parse((await startChat('Ирис.json')).json()).chat.id;
  }

  const previewPrompt = (chatId: string) =>
    api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId, draftUserMessage: 'Привет' },
    });

  it('a chat cannot be started from a damaged card, which answers 404 like a deleted one', async () => {
    await writeCard('{ "name": "Ирис"');

    const refused = await startChat('Ирис.json');

    expect(refused.statusCode).toBe(404);
    expect(ApiProblemSchema.parse(refused.json()).code).toBe('character_not_found');
  });

  it('a chat whose card was damaged later still gets its prompt, without the card', async () => {
    await writeCard(JSON.stringify({ description: 'Ведьма с болот.', name: 'Ирис' }));
    const chatId = await startedChatId();
    expect((await previewPrompt(chatId)).body).toContain('Ведьма с болот.');

    await writeCard('null');
    const preview = await previewPrompt(chatId);

    expect(preview.statusCode).toBe(200);
    expect(preview.body).not.toContain('Ведьма с болот.');
  });

  it.each([
    'Ирис.png',
    'Ирис.jpg',
    'Ирис.jpeg',
    'Ирис.webp',
  ])('a chat stored with the image id %s from before the JSON cards gets the card into its prompt', async (imageId) => {
    await writeCard(JSON.stringify({ description: 'Ведьма с болот.', name: 'Ирис' }));
    const chatId = await startedChatId();
    const chatPath = path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);
    const stored = await fs.readFile(chatPath, 'utf8');
    expect(stored).toContain('"Ирис.json"');
    await fs.writeFile(chatPath, stored.replaceAll('"Ирис.json"', JSON.stringify(imageId)), 'utf8');

    const session = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    expect(session.json()).toMatchObject({ characterId: imageId });
    expect((await previewPrompt(chatId)).body).toContain('Ведьма с болот.');
  });
});

describe('character routes: avatar caching', () => {
  const api = useTestApi();

  const REVALIDATE = 'private, no-cache';
  const IMMUTABLE = 'private, max-age=31536000, immutable';
  const CHANGED_AT = new Date('2026-11-01T10:00:00.123Z');
  const REPLACED_AT = new Date('2026-11-02T10:00:00.456Z');
  const OLD_IMAGE = Buffer.from('old image');
  const NEW_IMAGE = Buffer.from('new image');
  const unversionedUrl = characterAvatarUrl('Ирис.json');

  async function storeImage(bytes: Buffer, changedAt: Date): Promise<void> {
    const imagePath = path.join(api().dataRoot, 'characters', 'Ирис.webp');
    await fs.writeFile(imagePath, bytes);
    await fs.utimes(imagePath, changedAt, changedAt);
  }

  async function storeCharacterWithAvatar(): Promise<void> {
    await fs.mkdir(path.join(api().dataRoot, 'characters'), { recursive: true });
    await fs.writeFile(path.join(api().dataRoot, 'characters', 'Ирис.json'), JSON.stringify({ name: 'Ирис' }));
    await storeImage(OLD_IMAGE, CHANGED_AT);
  }

  async function listedAvatarUrl(): Promise<string> {
    const response = await api().app.inject({ method: 'GET', url: '/api/characters' });
    return CharacterListResponseSchema.parse(response.json()).items[0]?.avatarUrl ?? '';
  }

  const getAvatar = (url: string, headers: Record<string, string> = {}) =>
    api().app.inject({ headers, method: 'GET', url });

  it('the unversioned avatar URL is revalidated on every request', async () => {
    await storeCharacterWithAvatar();

    const response = await getAvatar(unversionedUrl);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe(REVALIDATE);
    expect(response.headers.etag).toMatch(/^W\/".+"$/u);
    expect(response.rawPayload.equals(OLD_IMAGE)).toBe(true);
  });

  it('a matching If-None-Match answers 304 with the same caching headers and no body', async () => {
    await storeCharacterWithAvatar();
    const versionedUrl = await listedAvatarUrl();

    for (const url of [unversionedUrl, versionedUrl]) {
      const first = await getAvatar(url);
      const entityTag = String(first.headers.etag);
      const second = await getAvatar(url, { 'If-None-Match': `"other", ${entityTag}` });

      expect(second.statusCode).toBe(304);
      expect(second.rawPayload).toHaveLength(0);
      expect(second.headers.etag).toBe(entityTag);
      expect(second.headers['cache-control']).toBe(first.headers['cache-control']);
    }
  });

  it('the current versioned URL is cached as immutable', async () => {
    await storeCharacterWithAvatar();
    const versionedUrl = await listedAvatarUrl();

    const response = await getAvatar(versionedUrl);

    expect(versionedUrl).toBe(characterAvatarUrl('Ирис.json', CHANGED_AT.getTime()));
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe(IMMUTABLE);
  });

  it('a stale version is not cached as immutable', async () => {
    await storeCharacterWithAvatar();
    const staleUrl = await listedAvatarUrl();
    await storeImage(NEW_IMAGE, REPLACED_AT);

    const response = await getAvatar(staleUrl);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe(REVALIDATE);
    expect(response.rawPayload.equals(NEW_IMAGE)).toBe(true);
    expect((await getAvatar(await listedAvatarUrl())).headers['cache-control']).toBe(IMMUTABLE);
  });

  it('after a replace, the unversioned URL serves the new image', async () => {
    await storeCharacterWithAvatar();
    const entityTag = String((await getAvatar(unversionedUrl)).headers.etag);
    await storeImage(NEW_IMAGE, REPLACED_AT);

    const response = await getAvatar(unversionedUrl, { 'If-None-Match': entityTag });

    expect(response.statusCode).toBe(200);
    expect(response.headers.etag).not.toBe(entityTag);
    expect(response.rawPayload.equals(NEW_IMAGE)).toBe(true);
  });

  it('a deleted avatar answers 404 to a browser that still holds its tag', async () => {
    await storeCharacterWithAvatar();
    const entityTag = String((await getAvatar(unversionedUrl)).headers.etag);
    await api().app.inject({ method: 'DELETE', url: unversionedUrl });

    const response = await getAvatar(unversionedUrl, { 'If-None-Match': entityTag });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'avatar_not_found' });
  });

  it('a version that is not a decimal number answers 400', async () => {
    await storeCharacterWithAvatar();

    expect((await getAvatar(`${unversionedUrl}?v=latest`)).statusCode).toBe(400);
  });
});
