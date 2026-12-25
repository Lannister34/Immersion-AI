import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type CharacterDetailDto,
  CharacterDetailResponseSchema,
  CharacterListResponseSchema,
  type CharacterSummaryDto,
  characterAvatarUrl,
} from '@immersion/contracts/characters';
import { describe, expect, it, vi } from 'vitest';

import { buildCharacterCardPng } from '../../../../test-support/character-card-png.js';
import { failAtomicWriteTo, failFileRemovalOf } from '../../../../test-support/failing-file-operations.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const CARD_IMAGE = buildCharacterCardPng({ data: { name: 'Ирис' }, spec: 'chara_card_v2' });

describe('character routes: files left by a failed step', () => {
  const api = useTestApi();

  const charactersDirectory = (): string => path.join(api().dataRoot, 'characters');

  async function writeStoredFile(fileName: string, content: string | Buffer): Promise<void> {
    await fs.mkdir(charactersDirectory(), { recursive: true });
    await fs.writeFile(path.join(charactersDirectory(), fileName), content);
  }

  async function storeLegacyCard(): Promise<void> {
    await writeStoredFile('Ирис.png', CARD_IMAGE);
    expect(await listCharacters()).toEqual([expect.objectContaining({ id: 'Ирис.json', name: 'Ирис' })]);
  }

  async function storedFileNames(): Promise<string[]> {
    return (await fs.readdir(charactersDirectory())).sort();
  }

  async function listCharacters(): Promise<CharacterSummaryDto[]> {
    const response = await api().app.inject({ method: 'GET', url: '/api/characters' });
    expect(response.statusCode).toBe(200);
    return CharacterListResponseSchema.parse(response.json()).items;
  }

  async function deleteStatus(id: string): Promise<number> {
    const url = `/api/characters/${encodeURIComponent(id)}`;
    return (await api().app.inject({ method: 'DELETE', url })).statusCode;
  }

  const importCard = () =>
    api().app.inject({
      method: 'POST',
      url: '/api/characters/import',
      payload: { contentBase64: CARD_IMAGE.toString('base64'), fileName: 'card.png' },
    });

  async function importedCharacter(): Promise<CharacterDetailDto> {
    const response = await importCard();
    expect(response.statusCode).toBe(201);
    return CharacterDetailResponseSchema.parse(response.json()).character;
  }

  it('a delete that cannot remove the avatar keeps the card and its avatar', async () => {
    await storeLegacyCard();
    const before = await listCharacters();
    failFileRemovalOf('Ирис.png', 'EPERM');

    expect(await deleteStatus('Ирис.json')).toBe(500);

    expect(await storedFileNames()).toEqual(['Ирис.json', 'Ирис.png']);
    expect(await listCharacters()).toEqual(before);
    expect(before[0]?.avatarUrl).not.toBeNull();
  });

  it('a delete that cannot remove the card leaves it without an avatar, and a retry removes it for good', async () => {
    await storeLegacyCard();
    failFileRemovalOf('Ирис.json', 'EPERM');

    expect(await deleteStatus('Ирис.json')).toBe(500);

    expect(await storedFileNames()).toEqual(['Ирис.json']);
    expect(await listCharacters()).toEqual([expect.objectContaining({ avatarUrl: null, id: 'Ирис.json' })]);

    vi.restoreAllMocks();
    expect(await deleteStatus('Ирис.json')).toBe(204);
    expect(await listCharacters()).toEqual([]);
    expect(await storedFileNames()).toEqual([]);
  });

  it.each([
    'Ирис.png',
    'Ирис.webp',
  ])('a delete by the image id %s deletes the card and all its images', async (imageId) => {
    await storeLegacyCard();
    await writeStoredFile('Ирис.webp', 'image');

    expect(await deleteStatus(imageId)).toBe(204);

    expect(await storedFileNames()).toEqual([]);
    expect(await listCharacters()).toEqual([]);
  });

  it('a delete by the id of an image that belongs to no card answers 404 and keeps the image', async () => {
    await writeStoredFile('Чужая.webp', 'image');

    expect(await deleteStatus('Чужая.webp')).toBe(404);

    expect(await storedFileNames()).toEqual(['Чужая.webp']);
  });

  it('a card that is not JSON is deleted together with its avatar', async () => {
    await writeStoredFile('Сломанный.json', '{');
    await writeStoredFile('Сломанный.webp', 'image');

    expect(await deleteStatus('Сломанный.json')).toBe(204);

    expect(await storedFileNames()).toEqual([]);
  });

  it('the list and the avatar endpoint agree on the newest of two images', async () => {
    await writeStoredFile('Ирис.json', JSON.stringify({ name: 'Ирис' }));
    await writeStoredFile('Ирис.png', 'old');
    await writeStoredFile('Ирис.webp', 'new');
    const replacedAt = new Date('2026-11-02T10:00:00.000Z');
    await fs.utimes(path.join(charactersDirectory(), 'Ирис.png'), 0, 0);
    await fs.utimes(path.join(charactersDirectory(), 'Ирис.webp'), replacedAt, replacedAt);

    const versionedUrl = characterAvatarUrl('Ирис.json', replacedAt.getTime());
    expect((await listCharacters())[0]?.avatarUrl).toBe(versionedUrl);
    const avatar = await api().app.inject({ method: 'GET', url: versionedUrl });
    expect(avatar.body).toBe('new');
    expect(avatar.headers['cache-control']).toContain('immutable');
  });

  it('an import whose avatar cannot be written leaves nothing behind, and a retry gets the plain name', async () => {
    failAtomicWriteTo('Ирис.png', 'ENOSPC');

    expect((await importCard()).statusCode).toBe(500);

    expect(await storedFileNames()).toEqual([]);
    expect(await listCharacters()).toEqual([]);

    vi.restoreAllMocks();
    expect(await importedCharacter()).toMatchObject({ id: 'Ирис.json', name: 'Ирис' });
    expect(await storedFileNames()).toEqual(['Ирис.json', 'Ирис.png']);
  });

  it('an import that cannot be undone fails with the avatar error and logs the card it left', async () => {
    failAtomicWriteTo('Ирис.png', 'ENOSPC');
    failFileRemovalOf('Ирис.json', 'EPERM');

    expect((await importCard()).statusCode).toBe(500);

    const errors = api().logs.lines.filter((line) => line.level === 'error');
    expect(errors).toEqual([
      expect.objectContaining({ characterId: 'Ирис.json', err: expect.objectContaining({ code: 'EPERM' }) }),
      expect.objectContaining({ err: expect.objectContaining({ code: 'ENOSPC' }) }),
    ]);
    expect(await storedFileNames()).toEqual(['Ирис.json']);
    expect(await listCharacters()).toEqual([expect.objectContaining({ avatarUrl: null, id: 'Ирис.json' })]);
  });
});
