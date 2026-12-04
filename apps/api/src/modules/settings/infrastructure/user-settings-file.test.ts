import fs from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createSerialQueue } from '../../../platform/concurrency/serial-queue.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { MISHA_IN_CP1251, textBytes, UTF8_BYTE_ORDER_MARK } from '../../../test-support/text-bytes.js';
import { useTemporaryDataRoot } from '../../../test-support/use-temporary-data-root.js';
import { UnreadableUserSettingsError } from '../application/unreadable-user-settings-error.js';
import { UserSettingsReadFailedError } from '../application/user-settings-read-failed-error.js';
import { UserSettingsFile } from './user-settings-file.js';

describe('UserSettingsFile', () => {
  const dataRoot = useTemporaryDataRoot();

  function settingsFileAt(fileName: string) {
    const logs = createCapturingLogger();
    const filePath = path.join(dataRoot(), fileName);
    const file = new UserSettingsFile({ filePath, logger: logs.logger, queue: createSerialQueue() });

    return { file, filePath, logs };
  }

  async function expectRefusedUpdate(
    file: UserSettingsFile,
    filePath: string,
    errorClass: typeof UnreadableUserSettingsError | typeof UserSettingsReadFailedError,
  ): Promise<void> {
    const before = await fs.readFile(filePath);
    const mutate = vi.fn((current: Record<string, unknown>) => ({ ...current, userName: 'Перезаписано' }));

    await expect(file.update(mutate)).rejects.toBeInstanceOf(errorClass);

    expect(mutate).not.toHaveBeenCalled();
    expect(await fs.readFile(filePath)).toEqual(before);
  }

  it('keeps both changes when two writers update concurrently', async () => {
    const { file, filePath } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, JSON.stringify({ userName: 'Тестер' }), 'utf8');
    const firstHeld = createDeferred();

    const first = file.update(async (current) => {
      await firstHeld.promise;
      return { ...current, activePresetId: 'тёплый' };
    });
    const second = file.update((current) => ({ ...current, backendMode: 'builtin' }));
    firstHeld.resolve();
    await Promise.all([first, second]);

    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({
      activePresetId: 'тёплый',
      backendMode: 'builtin',
      userName: 'Тестер',
    });
  });

  it('displays defaults for malformed JSON but never writes them back', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, '{ "userName": "Тестер",', 'utf8');

    expect(file.read()).toEqual({});
    expect(logs.lines).toEqual([expect.objectContaining({ filePath, level: 'warn', reason: 'invalid_json' })]);
    await expectRefusedUpdate(file, filePath, UnreadableUserSettingsError);
  });

  it('degrades a JSON value that is not an object to an empty object and logs a warning', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, '["Тестер"]', 'utf8');

    expect(file.read()).toEqual({});
    expect(logs.lines).toEqual([expect.objectContaining({ filePath, level: 'warn', reason: 'not_an_object' })]);
  });

  it('logs no text of a malformed file, which may hold provider keys', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, `{"providerConfigs":{"custom":{"apiKey":'sk-secret-key-value'}}}`, 'utf8');

    expect(file.read()).toEqual({});
    const refusal: unknown = await file.update((current) => current).catch((error: unknown) => error);

    expect(logs.lines).toHaveLength(1);
    expect(JSON.stringify(logs.lines)).not.toContain('sk-secret');
    expect(refusal).toBeInstanceOf(UnreadableUserSettingsError);
    expect(JSON.stringify(refusal, Object.getOwnPropertyNames(refusal))).not.toContain('sk-secret');
    expect((refusal as Error).cause).toBeUndefined();
  });

  it('refuses an update over malformed JSON without calling the mutator or changing the bytes', async () => {
    const { file, filePath } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, '{ "userName": "Тестер", "trunc', 'utf8');

    await expectRefusedUpdate(file, filePath, UnreadableUserSettingsError);
  });

  it('refuses an update over a file that is not valid UTF-8', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, textBytes('{"userName":"', MISHA_IN_CP1251, '"}'));

    expect(file.read()).toEqual({});
    expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', reason: 'invalid_utf8' })]);
    await expectRefusedUpdate(file, filePath, UnreadableUserSettingsError);
  });

  it.each([
    ['a JSON array', '["Тестер"]'],
    ['null', 'null'],
    ['a string', '"Тестер"'],
  ])('refuses an update when the file holds %s', async (_label, content) => {
    const { file, filePath } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, content, 'utf8');

    await expectRefusedUpdate(file, filePath, UnreadableUserSettingsError);
  });

  it('treats an empty file as damaged, not as missing', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, '');

    expect(file.read()).toEqual({});
    expect(logs.lines).toEqual([expect.objectContaining({ level: 'warn', reason: 'invalid_json' })]);
    await expectRefusedUpdate(file, filePath, UnreadableUserSettingsError);
  });

  it('reports a failed disk read as a read failure, not as a damaged file', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    await fs.mkdir(filePath);
    const mutate = vi.fn((current: Record<string, unknown>) => current);

    expect(file.read()).toEqual({});
    expect(logs.lines).toEqual([expect.objectContaining({ errnoCode: expect.any(String), filePath, level: 'warn' })]);

    const refusal: unknown = await file.update(mutate).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(UserSettingsReadFailedError);
    expect(refusal).toMatchObject({ errnoCode: expect.any(String), filePath });
    expect(mutate).not.toHaveBeenCalled();
    expect((await fs.stat(filePath)).isDirectory()).toBe(true);
  });

  it('starts an update from an empty document when the file is missing, creating its folder', async () => {
    const { file, filePath, logs } = settingsFileAt(path.join('вложенная папка', 'user-settings.json'));

    expect(file.read()).toEqual({});
    await file.update((current) => ({ ...current, userName: 'Тестер' }));

    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({ userName: 'Тестер' });
    expect(logs.lines).toEqual([]);
  });

  it('keeps every key of a BOM-prefixed file and writes it back without the BOM', async () => {
    const { file, filePath, logs } = settingsFileAt('user-settings.json');
    const stored = { userName: 'Тестер', llmServerConfig: { port: 5010 }, unknownFutureKey: { nested: ['ё'] } };
    await fs.writeFile(filePath, textBytes(UTF8_BYTE_ORDER_MARK, JSON.stringify(stored)));

    expect(file.read()).toEqual(stored);
    await file.update((current) => ({ ...current, activePresetId: 'тёплый' }));

    const written = await fs.readFile(filePath);

    expect([...written.subarray(0, UTF8_BYTE_ORDER_MARK.length)]).not.toEqual([...UTF8_BYTE_ORDER_MARK]);
    expect(JSON.parse(written.toString('utf8'))).toEqual({ ...stored, activePresetId: 'тёплый' });
    expect(logs.lines).toEqual([]);
  });

  it('runs the next queued update after a refused one', async () => {
    const { file, filePath } = settingsFileAt('user-settings.json');
    await fs.writeFile(filePath, '{ "userName": ', 'utf8');

    await expect(file.update((current) => current)).rejects.toBeInstanceOf(UnreadableUserSettingsError);
    await fs.writeFile(filePath, JSON.stringify({ userName: 'Тестер' }), 'utf8');
    await file.update((current) => ({ ...current, backendMode: 'builtin' }));

    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({ backendMode: 'builtin', userName: 'Тестер' });
  });
});
