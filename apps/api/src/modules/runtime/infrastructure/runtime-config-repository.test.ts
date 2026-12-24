import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createInMemoryUserSettings } from '../../../test-support/in-memory-user-settings.js';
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

    expect(settings.read()).toEqual({ llmServerConfig: { gpuLayers: 12, modelsDirs: ['модели'] } });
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
