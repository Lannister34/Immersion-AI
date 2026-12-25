import { RuntimeConfigCommandSchema, type RuntimeConfigSnapshot } from '@immersion/contracts/runtime';
import { describe, expect, it } from 'vitest';

import { decodeRuntimeConfig, mergeRuntimeConfig } from './stored-runtime-config.js';

const DEFAULT_MODELS_DIR = 'D:/Приложение/models';

const STORED: RuntimeConfigSnapshot = {
  modelsDirs: ['D:/Модели'],
  port: 5010,
  gpuLayers: 40,
  contextSize: 16_384,
  flashAttention: true,
  threads: 8,
};

const DEFAULTS: RuntimeConfigSnapshot = {
  modelsDirs: [DEFAULT_MODELS_DIR],
  port: 5001,
  gpuLayers: 0,
  contextSize: 8192,
  flashAttention: false,
  threads: 0,
};

function decodeSection(llmServerConfig: unknown) {
  return decodeRuntimeConfig({ llmServerConfig }, DEFAULT_MODELS_DIR);
}

describe('decodeRuntimeConfig', () => {
  it('reads a fully valid section as stored, reporting nothing', () => {
    expect(decodeSection(STORED)).toEqual({ config: STORED, ignoredFields: [] });
  });

  it('reads an absent section and absent fields as the defaults, reporting nothing', () => {
    expect(decodeRuntimeConfig({ userName: 'Тестер' }, DEFAULT_MODELS_DIR)).toEqual({
      config: DEFAULTS,
      ignoredFields: [],
    });
    expect(decodeSection({ gpuLayers: -1 })).toEqual({ config: { ...DEFAULTS, gpuLayers: -1 }, ignoredFields: [] });
  });

  it.each([
    ['port', -1],
    ['port', '5010'],
    ['gpuLayers', 1.5],
    ['contextSize', -1],
    ['contextSize', 0],
    ['contextSize', Number.POSITIVE_INFINITY],
    ['flashAttention', 'true'],
    ['threads', null],
  ] as const)('falls back to the default of %s alone when it is stored as %j', (field, value) => {
    expect(decodeSection({ ...STORED, [field]: value })).toEqual({
      config: { ...STORED, [field]: DEFAULTS[field] },
      ignoredFields: [`llmServerConfig.${field}`],
    });
  });

  it('decodes exactly the values the config command accepts', () => {
    const values = [-1, 0, 1, 1.5, 65_536, 10_000_000_000_000_000, '1', '', true, false, null, [], {}];

    for (const field of ['port', 'gpuLayers', 'contextSize', 'flashAttention', 'threads'] as const) {
      const accepted = values.filter((value) => RuntimeConfigCommandSchema.safeParse({ [field]: value }).success);
      const decoded = values.filter((value) => decodeSection({ [field]: value }).ignoredFields.length === 0);

      expect(decoded, field).toEqual(accepted);
      expect(
        accepted.map((value) => decodeSection({ [field]: value }).config[field]),
        field,
      ).toEqual(accepted);
    }
  });

  it('keeps an explicit empty models directory list', () => {
    expect(decodeSection({ ...STORED, modelsDirs: [] })).toEqual({
      config: { ...STORED, modelsDirs: [] },
      ignoredFields: [],
    });
  });

  it('skips the models directory entries that do not decode and keeps the others, trimmed', () => {
    expect(decodeSection({ ...STORED, modelsDirs: [' D:/Модели ', 7, '   ', null, 'модели'] })).toEqual({
      config: { ...STORED, modelsDirs: ['D:/Модели', 'модели'] },
      ignoredFields: [
        { path: 'llmServerConfig.modelsDirs.1', entry: 7 },
        { path: 'llmServerConfig.modelsDirs.2', entry: '   ' },
        { path: 'llmServerConfig.modelsDirs.3', entry: null },
      ],
    });
  });

  it('uses the default models directory when the stored list is not an array', () => {
    expect(decodeSection({ ...STORED, modelsDirs: 'D:/Модели' })).toEqual({
      config: { ...STORED, modelsDirs: [DEFAULT_MODELS_DIR] },
      ignoredFields: ['llmServerConfig.modelsDirs'],
    });
  });

  it.each([null, 'D:/Модели', 5001, [STORED]])('decodes the section stored as %j to the defaults', (section) => {
    expect(decodeSection(section)).toEqual({ config: DEFAULTS, ignoredFields: ['llmServerConfig'] });
  });

  it('reports the fields it does not know by name', () => {
    expect(decodeSection({ ...STORED, splitMode: 'row', слои: 3 })).toEqual({
      config: STORED,
      ignoredFields: ['llmServerConfig.splitMode', 'llmServerConfig.слои'],
    });
  });
});

describe('mergeRuntimeConfig', () => {
  it('sets only the fields of the patch, keeping unknown fields and values that do not decode as stored', () => {
    const section = { contextSize: -1, modelsDirs: ['модели', 7], port: 'пять тысяч', splitMode: { mode: 'row' } };

    expect(mergeRuntimeConfig({ gpuLayers: 12 }, { userName: 'Тестер', llmServerConfig: section })).toEqual({
      userName: 'Тестер',
      llmServerConfig: { ...section, gpuLayers: 12 },
    });
  });

  it('replaces a value that does not decode when the patch sets that field', () => {
    expect(mergeRuntimeConfig({ port: 5010 }, { llmServerConfig: { port: 'пять тысяч', threads: -4 } })).toEqual({
      llmServerConfig: { port: 5010, threads: -4 },
    });
  });

  it('starts a section of its own when none is stored or the stored one is not an object', () => {
    expect(mergeRuntimeConfig({ threads: 4 }, {})).toEqual({ llmServerConfig: { threads: 4 } });
    expect(mergeRuntimeConfig({ threads: 4 }, { llmServerConfig: 'сломано' })).toEqual({
      llmServerConfig: { threads: 4 },
    });
  });

  it('changes nothing for an empty patch, even when the section is not an object', () => {
    const document = { userName: 'Тестер', llmServerConfig: 'сломано' };

    expect(mergeRuntimeConfig({}, document)).toEqual(document);
  });
});
