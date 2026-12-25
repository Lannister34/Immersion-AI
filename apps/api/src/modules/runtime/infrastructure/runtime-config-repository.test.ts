import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
import { linkDirectory } from '../../../test-support/link-directory.js';
import type { UserSettingsRecord } from '../../settings/index.js';
import { RuntimeConfigRepository } from './runtime-config-repository.js';

const DATA_ROOT = path.join(os.tmpdir(), 'Данные');
const DEFAULT_MODELS_DIR = path.join(os.tmpdir(), 'Приложение', 'models');

function createRepository(document: UserSettingsRecord) {
  const settings = createInMemoryUserSettings(document);
  const logs = createCapturingLogger();
  const repository = new RuntimeConfigRepository({
    dataRoot: DATA_ROOT,
    defaultModelsDir: () => DEFAULT_MODELS_DIR,
    document: settings,
    logger: logs.logger,
  });

  return { logs, repository, settings };
}

describe('RuntimeConfigRepository', () => {
  const temporaryRoots: string[] = [];

  afterEach(async () => {
    for (const root of temporaryRoots.splice(0)) await fs.rm(root, { force: true, recursive: true });
  });

  async function createTemporaryRoot(): Promise<string> {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'immersion-runtime-config-'));
    temporaryRoots.push(root);

    return root;
  }

  it('resolves relative models directories against the data root and leaves absolute ones as spelled', () => {
    const absolute = `${DATA_ROOT}${path.sep}..${path.sep}Модели`;
    const { repository } = createRepository({ llmServerConfig: { modelsDirs: ['модели/gguf', '../рядом', absolute] } });

    expect(repository.read().modelsDirs).toEqual([
      path.join(DATA_ROOT, 'модели', 'gguf'),
      path.join(os.tmpdir(), 'рядом'),
      absolute,
    ]);
  });

  it('reads the default models directory while no list is stored', () => {
    expect(createRepository({}).repository.read().modelsDirs).toEqual([DEFAULT_MODELS_DIR]);
  });

  it('leaves the stored spelling of a relative directory alone when another field is saved', async () => {
    const { repository, settings } = createRepository({ llmServerConfig: { modelsDirs: ['модели'] } });

    await repository.merge({ gpuLayers: 12 });

    expect(settings.read()).toEqual({ llmServerConfig: { gpuLayers: 12, modelsDirs: ['модели'] } });
  });

  it('keeps both of two concurrent saves of different fields', async () => {
    const { repository, settings } = createRepository({});

    await Promise.all([repository.merge({ gpuLayers: 12 }), repository.merge({ modelsDirs: ['модели'] })]);

    expect(settings.read()).toEqual({
      llmServerConfig: { gpuLayers: 12, modelsDirs: [path.join(DATA_ROOT, 'модели')] },
    });
  });

  it('stores the list of the later save when resolving the folders of the earlier one takes longer', async () => {
    const { repository, settings } = createRepository({});
    const firstFolder = path.join(DATA_ROOT, 'первая');
    const firstRealPath = createDeferred<string>();
    const secondFolder = path.join(DATA_ROOT, 'вторая');
    vi.spyOn(fs, 'realpath')
      .mockImplementationOnce(() => firstRealPath.promise)
      .mockResolvedValueOnce(secondFolder);

    const earlier = repository.merge({ modelsDirs: [firstFolder] });
    const later = repository.merge({ modelsDirs: [secondFolder] });
    await new Promise((resolve) => setImmediate(resolve));
    firstRealPath.resolve(firstFolder);
    await Promise.all([earlier, later]);

    expect(settings.read()).toEqual({ llmServerConfig: { modelsDirs: [secondFolder] } });
  });

  it('stores each missing directory once and absolute, in the first place it was listed', async () => {
    const { logs, repository, settings } = createRepository({});
    const absolute = path.join(DATA_ROOT, 'модели');

    await repository.merge({
      modelsDirs: ['модели', path.join(os.tmpdir(), 'рядом'), `${absolute}${path.sep}`, '../рядом', 'модели/gguf/..'],
    });

    expect(settings.read()).toEqual({
      llmServerConfig: { modelsDirs: [absolute, path.join(os.tmpdir(), 'рядом')] },
    });
    expect(logs.lines).toEqual([]);
  });

  it('stores a folder and a link to it once, under the spelling listed first, and keeps its subfolder', async (context) => {
    const root = await createTemporaryRoot();
    const folder = path.join(root, 'Модели');
    const nested = path.join(folder, 'Гемма');
    const link = path.join(root, 'Ссылка на модели');
    await fs.mkdir(nested, { recursive: true });
    await linkDirectory(context, folder, link);
    const { repository, settings } = createRepository({});

    await repository.merge({ modelsDirs: [link, folder, nested] });

    expect(settings.read()).toEqual({ llmServerConfig: { modelsDirs: [link, nested] } });
  });

  it.skipIf(process.platform === 'win32')(
    'off Windows keeps a folder reached through a link and a parent segment beside its namesake, also while it is gone',
    async (context) => {
      const root = await createTemporaryRoot();
      const target = path.join(root, 'Диск', 'Цель');
      const opened = path.join(root, 'Диск', 'Модели');
      const namesake = path.join(root, 'Модели');
      const throughLink = `${root}/Ссылка/../Модели`;
      await fs.mkdir(target, { recursive: true });
      await fs.mkdir(opened);
      await fs.mkdir(namesake);
      await linkDirectory(context, target, path.join(root, 'Ссылка'));
      const { logs, repository, settings } = createRepository({});

      await repository.merge({ modelsDirs: [throughLink, namesake, opened] });
      expect(settings.read()).toEqual({ llmServerConfig: { modelsDirs: [throughLink, namesake] } });

      await fs.rm(path.join(root, 'Диск'), { recursive: true });
      await repository.merge({ modelsDirs: [throughLink, namesake] });
      expect(settings.read()).toEqual({ llmServerConfig: { modelsDirs: [throughLink, namesake] } });
      expect(logs.lines).toEqual([]);
    },
  );

  it('keeps a directory the file system refuses to resolve and logs the refusal', async () => {
    const { logs, repository, settings } = createRepository({});
    const locked = path.join(DATA_ROOT, 'Отключённый диск');
    const other = path.join(DATA_ROOT, 'модели');
    vi.spyOn(fs, 'realpath').mockRejectedValue(Object.assign(new Error('EIO: realpath'), { code: 'EIO' }));

    await repository.merge({ modelsDirs: [locked, other, locked] });

    expect(settings.read()).toEqual({ llmServerConfig: { modelsDirs: [locked, other] } });
    expect(logs.lines).toContainEqual(expect.objectContaining({ code: 'EIO', directory: locked, level: 'warn' }));
  });

  it('logs each unknown or undecodable field once by its path and never logs a value', async () => {
    const { logs, repository, settings } = createRepository({
      llmServerConfig: { contextSize: 'секрет', modelsDirs: ['D:/Модели', { секрет: 1 }], splitMode: 'секрет' },
    });

    repository.read();
    repository.read();
    await settings.update((current) => ({
      ...current,
      llmServerConfig: { ...(current.llmServerConfig as object), threads: 'секрет' },
    }));
    repository.read();
    repository.read();

    expect(logs.lines.map(({ fields, level }) => ({ fields, level }))).toEqual([
      {
        fields: ['llmServerConfig.modelsDirs.1', 'llmServerConfig.contextSize', 'llmServerConfig.splitMode'],
        level: 'warn',
      },
      { fields: ['llmServerConfig.threads'], level: 'warn' },
    ]);
    expect(JSON.stringify(logs.lines)).not.toContain('секрет');
  });
});
