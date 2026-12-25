import { DEFAULT_SAMPLING_PARAMETERS, SettingsSamplerOverviewSchema } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { samplerPresetFixture } from '../../../test-support/sampler-preset-fixture.js';
import { storedSamplerPreset } from '../../../test-support/stored-sampler-preset.js';
import type { SamplerSettingsChange } from '../application/sampler-settings-store.js';
import { toSettingsSamplerOverview } from '../application/settings-sampler-overview.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';
import {
  addSamplerPreset,
  bindModel,
  chooseSamplerPreset,
  removeSamplerPreset,
  replaceSamplerPreset,
  unbindModel,
} from '../domain/sampler-settings.js';
import { decodeSamplerSettings, encodeSamplerSettings } from './stored-sampler-settings.js';

const DEFAULT_PRESET = { id: 'default', name: 'Default', ...DEFAULT_SAMPLING_PARAMETERS };
const STORED_DEFAULT_PRESET = storedSamplerPreset('default', 'Default', { max_length: 'unlimited' });
const HAND_EDITED_PRESET = {
  id: 'ночной',
  name: 'Ночной',
  max_context_length: -1,
  mirostat: { режим: 2 },
  temperature: 'горячо',
  top_k: 40,
};
const UNDECODABLE_ENTRIES = [
  null,
  'тёплый',
  ['тёплый'],
  { id: 'безымянный', name: '', top_k: 5 },
  { name: 'Без идентификатора' },
  { id: 17, name: 'Семнадцать' },
];

function changed(document: UserSettingsRecord, change: SamplerSettingsChange): UserSettingsRecord {
  const current = decodeSamplerSettings(document).settings;

  return encodeSamplerSettings({ current, next: change(current), document });
}

function parsedJson(text: string): UserSettingsRecord {
  return Object.fromEntries(Object.entries(JSON.parse(text)));
}

describe('decodeSamplerSettings', () => {
  it.each([
    ['nothing', {}],
    ['an empty list', { samplerPresets: [] }],
  ])('materializes the Default preset when %s is stored', (_label, document) => {
    expect(decodeSamplerSettings(document)).toEqual({
      settings: {
        presets: [DEFAULT_PRESET],
        nonPresetEntryIds: new Set(),
        chosenPresetId: null,
        modelBindings: new Map(),
      },
      ignoredFields: [],
    });
  });

  it('skips and reports entries without a usable id or name', () => {
    const { settings, ignoredFields } = decodeSamplerSettings({
      samplerPresets: [...UNDECODABLE_ENTRIES, storedSamplerPreset('тёплый', 'Тёплый')],
    });

    expect(settings.presets.map((preset) => preset.id)).toEqual(['тёплый']);
    expect(settings.nonPresetEntryIds).toEqual(new Set(['безымянный']));
    expect(ignoredFields).toEqual(
      UNDECODABLE_ENTRIES.map((entry, index) => ({ path: `samplerPresets.${index}`, entry })),
    );
  });

  it('keeps ids and names with surrounding spaces as stored', () => {
    const { settings } = decodeSamplerSettings({
      activePresetId: ' x ',
      samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый'), storedSamplerPreset(' x ', ' ')],
    });

    expect(settings.presets[1]).toMatchObject({ id: ' x ', name: ' ' });
    expect(settings.chosenPresetId).toBe(' x ');
  });

  it('keeps the first of two entries with the same id', () => {
    const shadowed = storedSamplerPreset('тёплый', 'Второй');
    const { settings, ignoredFields } = decodeSamplerSettings({
      samplerPresets: [storedSamplerPreset('тёплый', 'Первый'), shadowed],
    });

    expect(settings.presets.map((preset) => preset.name)).toEqual(['Первый']);
    expect(ignoredFields).toEqual([{ path: 'samplerPresets.1', entry: shadowed }]);
  });

  it('falls back per field to the default values, reporting present values but not absent ones', () => {
    const { settings, ignoredFields } = decodeSamplerSettings({ samplerPresets: [HAND_EDITED_PRESET] });

    expect(settings.presets).toEqual([{ ...DEFAULT_PRESET, id: 'ночной', name: 'Ночной', topK: 40 }]);
    expect([...ignoredFields].sort()).toEqual([
      'samplerPresets.ночной.max_context_length',
      'samplerPresets.ночной.temperature',
    ]);
  });

  it('reads values the preset form would refuse as the defaults, keeping the others, and reports them', () => {
    const { settings, ignoredFields } = decodeSamplerSettings({
      samplerPresets: [
        storedSamplerPreset('тёплый', 'Тёплый', {
          max_context_length: 0,
          min_p: 3,
          rep_pen: 1.2,
          temperature: 25,
          top_p: 5,
        }),
      ],
    });

    expect(settings.presets[0]).toMatchObject({
      maxContextLength: 0,
      minP: DEFAULT_SAMPLING_PARAMETERS.minP,
      repeatPenalty: 1.2,
      temperature: DEFAULT_SAMPLING_PARAMETERS.temperature,
      topP: DEFAULT_SAMPLING_PARAMETERS.topP,
    });
    expect([...ignoredFields].sort()).toEqual([
      'samplerPresets.тёплый.min_p',
      'samplerPresets.тёплый.temperature',
      'samplerPresets.тёплый.top_p',
    ]);
  });

  it('decodes a hostile document into an overview the response contract accepts', () => {
    const { settings, ignoredFields } = decodeSamplerSettings(
      parsedJson(`{
        "activePresetId": 5,
        "modelPresetMap": { "__proto__": "a", "constructor": 1, " ": "a", "Гемма.gguf": "нет такого", " Квен.gguf ": " a " },
        "samplerPresets": [{ "id": "a", "name": "А", "temperature": 1e999, "top_k": 1e300, "max_length": 0 }]
      }`),
    );

    expect(SettingsSamplerOverviewSchema.safeParse(toSettingsSamplerOverview(settings)).success).toBe(true);
    expect(settings.modelBindings).toEqual(
      new Map([
        ['__proto__', 'a'],
        ['Квен.gguf', 'a'],
      ]),
    );
    expect([...ignoredFields].sort()).toEqual([
      'activePresetId',
      'modelPresetMap.constructor',
      'samplerPresets.a.max_length',
      'samplerPresets.a.temperature',
      'samplerPresets.a.top_k',
    ]);
  });

  it('reads sections of the wrong type as empty and reports them', () => {
    expect(decodeSamplerSettings({ modelPresetMap: ['a'], samplerPresets: { a: 1 } })).toEqual({
      settings: {
        presets: [DEFAULT_PRESET],
        nonPresetEntryIds: new Set(),
        chosenPresetId: null,
        modelBindings: new Map(),
      },
      ignoredFields: ['samplerPresets', 'modelPresetMap'],
    });
  });
});

describe('encodeSamplerSettings', () => {
  it('writes untouched presets back verbatim, including unknown keys and out-of-range values', () => {
    const document = { futureKey: { flag: true }, samplerPresets: [HAND_EDITED_PRESET], userName: 'Тестер' };

    expect(changed(document, (current) => bindModel(current, 'Квен.gguf', 'ночной'))).toEqual({
      ...document,
      modelPresetMap: { 'Квен.gguf': 'ночной' },
    });
  });

  it('keeps unknown keys of an updated preset', () => {
    const written = changed({ samplerPresets: [HAND_EDITED_PRESET] }, (current) =>
      replaceSamplerPreset(current, samplerPresetFixture({ id: 'ночной', name: 'Полночь', temperature: 0.4 })),
    );

    expect(written.samplerPresets).toEqual([
      expect.objectContaining({ id: 'ночной', mirostat: { режим: 2 }, name: 'Полночь', temperature: 0.4 }),
    ]);
    expect(decodeSamplerSettings(written).ignoredFields).toEqual([]);
  });

  it('keeps undecodable preset entries and bindings on disk', () => {
    const modelPresetMap = { ' Квен.gguf ': 'тёплый', 'Гемма.gguf': 'нет такого', 'Фи.gguf': 3 };
    const document = {
      modelPresetMap,
      samplerPresets: [...UNDECODABLE_ENTRIES, storedSamplerPreset('тёплый', 'Тёплый')],
    };
    const added = samplerPresetFixture({ id: 'новый', name: 'Новый' });

    const written = changed(document, (current) =>
      bindModel(addSamplerPreset(current, added), 'Мистраль.gguf', 'новый'),
    );

    expect(written).toEqual({
      modelPresetMap: { ...modelPresetMap, 'Мистраль.gguf': 'новый' },
      samplerPresets: [...document.samplerPresets, expect.objectContaining({ id: 'новый', name: 'Новый' })],
    });
  });

  it('appends the materialized Default to a file without a usable preset', () => {
    const written = changed({ samplerPresets: UNDECODABLE_ENTRIES }, (current) =>
      chooseSamplerPreset(current, 'default'),
    );

    expect(written).toEqual({
      activePresetId: 'default',
      samplerPresets: [...UNDECODABLE_ENTRIES, STORED_DEFAULT_PRESET],
    });
  });

  it('writes activePresetId only when it changed', () => {
    const document = { activePresetId: 'удалённый вручную', samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый')] };

    expect(changed(document, (current) => bindModel(current, 'Квен.gguf', 'тёплый')).activePresetId).toBe(
      'удалённый вручную',
    );
    expect(changed(document, (current) => chooseSamplerPreset(current, 'тёплый')).activePresetId).toBe('тёплый');
  });

  it('deletes every entry of a preset stored twice, so the shadowed one does not come back', () => {
    const document = {
      samplerPresets: [
        storedSamplerPreset('тёплый', 'Первый'),
        storedSamplerPreset('холодный', 'Холодный'),
        storedSamplerPreset('тёплый', 'Второй'),
      ],
    };

    expect(changed(document, (current) => removeSamplerPreset(current, 'тёплый')).samplerPresets).toEqual([
      storedSamplerPreset('холодный', 'Холодный'),
    ]);
  });

  it('rewrites and deletes a binding stored under a name with surrounding spaces', () => {
    const document = {
      modelPresetMap: { ' Квен.gguf ': 'тёплый', 'Гемма.gguf': 'холодный' },
      samplerPresets: [storedSamplerPreset('тёплый', 'Тёплый'), storedSamplerPreset('холодный', 'Холодный')],
    };

    expect(changed(document, (current) => bindModel(current, 'Квен.gguf', 'холодный')).modelPresetMap).toEqual({
      'Квен.gguf': 'холодный',
      'Гемма.gguf': 'холодный',
    });
    expect(changed(document, (current) => unbindModel(current, 'Квен.gguf')).modelPresetMap).toEqual({
      'Гемма.gguf': 'холодный',
    });
  });

  describe('with two presets whose ids are equal after trimming', () => {
    const samplerPresets = [storedSamplerPreset('x', 'Без пробелов'), storedSamplerPreset(' x ', 'С пробелами')];
    const document = { modelPresetMap: { 'Гемма.gguf': 'x', 'Квен.gguf': ' x ', 'Фи.gguf': 'x ' }, samplerPresets };

    it('reads a binding as its exact preset and trims the id only when no preset has it', () => {
      expect(decodeSamplerSettings(document).settings.modelBindings).toEqual(
        new Map([
          ['Гемма.gguf', 'x'],
          ['Квен.gguf', ' x '],
          ['Фи.gguf', 'x'],
        ]),
      );
    });

    it.each([
      ['both presets', samplerPresets],
      ['only the spaced preset', [storedSamplerPreset(' x ', 'С пробелами')]],
    ])('reads back a binding to the spaced preset with %s stored', (_label, stored) => {
      const written = changed({ samplerPresets: stored }, (current) => bindModel(current, 'Квен.gguf', ' x '));

      expect(decodeSamplerSettings(written).settings.modelBindings).toEqual(new Map([['Квен.gguf', ' x ']]));
    });

    it.each([
      ['x', { 'Квен.gguf': ' x ' }],
      [' x ', { 'Гемма.gguf': 'x', 'Фи.gguf': 'x ' }],
    ])('drops only the bindings read as the deleted preset "%s"', (presetId, modelPresetMap) => {
      expect(changed(document, (current) => removeSamplerPreset(current, presetId)).modelPresetMap).toEqual(
        modelPresetMap,
      );
    });
  });

  describe('with two bindings whose names are equal after trimming', () => {
    const samplerPresets = [storedSamplerPreset('тёплый', 'Тёплый'), storedSamplerPreset('холодный', 'Холодный')];
    const document = { modelPresetMap: { ' Квен.gguf ': 'тёплый', 'Квен.gguf': 'холодный' }, samplerPresets };

    it('reads the first', () => {
      expect(decodeSamplerSettings(document).settings.modelBindings).toEqual(new Map([['Квен.gguf', 'тёплый']]));
    });

    it.each([
      ['тёплый', { 'Квен.gguf': 'холодный' }],
      ['холодный', { ' Квен.gguf ': 'тёплый' }],
    ])('drops only the binding to the deleted preset %s', (presetId, modelPresetMap) => {
      expect(changed(document, (current) => removeSamplerPreset(current, presetId)).modelPresetMap).toEqual(
        modelPresetMap,
      );
    });

    it('keeps a dangling one when the preset of the other is deleted', () => {
      const dangling = { ...document, modelPresetMap: { ' Квен.gguf ': 'тёплый', 'Квен.gguf': 'нет такого' } };

      expect(changed(dangling, (current) => removeSamplerPreset(current, 'тёплый')).modelPresetMap).toEqual({
        'Квен.gguf': 'нет такого',
      });
    });

    it('drops both when the model is unbound and replaces both when it is bound again', () => {
      expect(changed(document, (current) => unbindModel(current, 'Квен.gguf')).modelPresetMap).toEqual({});
      expect(changed(document, (current) => bindModel(current, 'Квен.gguf', 'холодный')).modelPresetMap).toEqual({
        'Квен.gguf': 'холодный',
      });
    });
  });

  it.each([
    ['absent', {}],
    ['of the wrong type', { modelPresetMap: ['тёплый'] }],
  ])('leaves a binding map that is %s alone when a preset is deleted', (_label, bindings) => {
    const samplerPresets = [storedSamplerPreset('тёплый', 'Тёплый'), storedSamplerPreset('холодный', 'Холодный')];

    expect(changed({ ...bindings, samplerPresets }, (current) => removeSamplerPreset(current, 'тёплый'))).toEqual({
      ...bindings,
      samplerPresets: [storedSamplerPreset('холодный', 'Холодный')],
    });
  });

  it('stores a binding for a model named __proto__ as an ordinary key', () => {
    const written = changed({}, (current) => bindModel(current, '__proto__', 'default'));

    expect(JSON.stringify(written.modelPresetMap)).toBe('{"__proto__":"default"}');
    expect(decodeSamplerSettings(written).settings.modelBindings).toEqual(new Map([['__proto__', 'default']]));
  });
});
