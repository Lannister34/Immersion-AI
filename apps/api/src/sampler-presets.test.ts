import fs from 'node:fs/promises';

import {
  type CreateSamplerPresetCommand,
  DEFAULT_SAMPLING_PARAMETERS,
  DeleteSamplerPresetResponseSchema,
  SamplerPresetMutationResponseSchema,
  SetActiveSamplerPresetResponseSchema,
  SettingsOverviewResponseSchema,
} from '@immersion/contracts/settings';
import { beforeEach, describe, expect, it } from 'vitest';

import { snapshotDataRoot } from './test-support/data-root-snapshot.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { textBytes } from './test-support/text-bytes.js';
import { useTestApi } from './test-support/use-test-api.js';

const BASE_PRESET: CreateSamplerPresetCommand = {
  contextTrimStrategy: 'trim_middle',
  maxContextLength: 8192,
  maxTokens: 600,
  minP: 0.02,
  name: 'Base',
  presencePenalty: 0,
  repeatPenalty: 1.05,
  repeatPenaltyRange: 2048,
  temperature: 1,
  topK: 0,
  topP: 1,
};

describe('sampler preset routes', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api().settings.write({
      userName: 'Tester',
      samplerPresets: [
        storedSamplerPreset('default', 'Default', { top_k: 20 }),
        storedSamplerPreset('mistral-v7-tekken', 'Mistral V7-Tekken'),
      ],
      activePresetId: 'default',
      modelPresetMap: {
        'sandbox.gguf': 'default',
        'cydonia.gguf': 'mistral-v7-tekken',
      },
    });
  });

  it('POST /sampler/presets creates a preset, assigns an id and surfaces it in the overview', async () => {
    const { app, settings } = api();
    const response = await app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, name: 'Roleplay long', topK: 42, temperature: 0.85 },
    });
    const payload = SamplerPresetMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(payload.preset.id).toBe('roleplay-long');
    expect(payload.preset.name).toBe('Roleplay long');
    expect(payload.preset.temperature).toBe(0.85);
    expect(payload.sampler.presets.some((preset) => preset.id === 'roleplay-long')).toBe(true);

    const persisted = await settings.read();
    expect(persisted.samplerPresets?.find((preset) => preset.id === 'roleplay-long')).toMatchObject({
      name: 'Roleplay long',
      temperature: 0.85,
      top_k: 42,
    });
  });

  it('POST /sampler/presets disambiguates the generated id when the slug already exists', async () => {
    const { app } = api();
    const first = await app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, name: 'Default' },
    });
    expect(first.statusCode).toBe(201);
    expect(SamplerPresetMutationResponseSchema.parse(first.json()).preset.id).toBe('default-2');

    const second = await app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, name: 'Default' },
    });
    expect(second.statusCode).toBe(201);
    expect(SamplerPresetMutationResponseSchema.parse(second.json()).preset.id).toBe('default-3');
  });

  it('POST /sampler/presets drops diacritics from the generated id', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, name: 'Crème brûlée' },
    });

    expect(response.statusCode).toBe(201);
    expect(SamplerPresetMutationResponseSchema.parse(response.json()).preset.id).toBe('creme-brulee');
  });

  it('PUT /sampler/presets/:presetId rewrites the preset fields and returns the updated overview', async () => {
    const { app } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/default',
      payload: { ...BASE_PRESET, name: 'Default tuned', temperature: 0.65 },
    });
    const payload = SamplerPresetMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.preset.name).toBe('Default tuned');
    expect(payload.preset.temperature).toBe(0.65);

    const overviewResponse = await app.inject({ method: 'GET', url: '/api/settings/overview' });
    const overview = SettingsOverviewResponseSchema.parse(overviewResponse.json());
    expect(overview.sampler.presets.find((preset) => preset.id === 'default')?.name).toBe('Default tuned');
  });

  it('PUT /sampler/presets/:presetId returns 404 for a missing preset', async () => {
    const response = await api().app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/missing',
      payload: { ...BASE_PRESET, name: 'Whatever' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'sampler_preset_not_found' });
  });

  it('POST /sampler/presets refuses a reply limit equal to the context size and writes nothing', async () => {
    const { app, dataRoot } = api();
    const before = await snapshotDataRoot(dataRoot);
    const response = await app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, maxContextLength: 32_768, maxTokens: 32_768, name: 'Ролевая длинная' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      code: 'reply_limit_exceeds_context',
      message:
        'Лимит ответа (32768) должен быть меньше размера контекста (32768): иначе в промпт попадает только последнее сообщение.',
    });
    expect(await snapshotDataRoot(dataRoot)).toEqual(before);
  });

  it('PUT /sampler/presets/:presetId refuses a reply limit above the context size and writes nothing', async () => {
    const { app, dataRoot } = api();
    const before = await snapshotDataRoot(dataRoot);
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/default',
      payload: { ...BASE_PRESET, maxContextLength: 4096, maxTokens: 4097, name: 'Ночная смена' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'reply_limit_exceeds_context' });
    expect(await snapshotDataRoot(dataRoot)).toEqual(before);
  });

  it('keeps a stored preset whose reply limit reaches the context readable, and lets it be repaired', async () => {
    const { app, settings } = api();
    await settings.write({
      activePresetId: 'dolgiy',
      samplerPresets: [
        storedSamplerPreset('dolgiy', 'Долгий разговор', { max_context_length: 32_768, max_length: 32_768 }),
      ],
      userName: 'Тестер',
    });
    const overviewResponse = await app.inject({ method: 'GET', url: '/api/settings/overview' });
    const overview = SettingsOverviewResponseSchema.parse(overviewResponse.json());

    expect(overviewResponse.statusCode).toBe(200);
    expect(overview.sampler.presets).toEqual([
      expect.objectContaining({ id: 'dolgiy', maxContextLength: 32_768, maxTokens: 32_768, name: 'Долгий разговор' }),
    ]);

    const repairResponse = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/dolgiy',
      payload: { ...BASE_PRESET, maxContextLength: 32_768, maxTokens: 1024, name: 'Долгий разговор' },
    });

    expect(repairResponse.statusCode).toBe(200);
    expect(SamplerPresetMutationResponseSchema.parse(repairResponse.json()).preset.maxTokens).toBe(1024);
  });

  it('DELETE /sampler/presets/:presetId removes the preset and reassigns active + cleans modelPresetMap', async () => {
    const response = await api().app.inject({ method: 'DELETE', url: '/api/settings/sampler/presets/default' });
    const payload = DeleteSamplerPresetResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.sampler.presets.some((preset) => preset.id === 'default')).toBe(false);
    expect(payload.sampler.activePresetId).toBe('mistral-v7-tekken');
    expect(payload.sampler.modelBindings.some((binding) => binding.modelName === 'sandbox.gguf')).toBe(false);
    expect(payload.sampler.modelBindings.some((binding) => binding.modelName === 'cydonia.gguf')).toBe(true);
  });

  it('DELETE /sampler/presets/:presetId refuses to delete the last preset', async () => {
    const { app, logs, settings } = api();
    await settings.write({
      userName: 'Tester',
      samplerPresets: [storedSamplerPreset('only', 'Only')],
      activePresetId: 'only',
    });
    const response = await app.inject({ method: 'DELETE', url: '/api/settings/sampler/presets/only' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: 'last_sampler_preset',
      message: 'Нельзя удалить последнюю предустановку.',
    });
    expect(logs.lines).toContainEqual(
      expect.objectContaining({ code: 'last_sampler_preset', level: 'info', statusCode: 409 }),
    );
    expect(logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('PUT /sampler/active-preset switches the active preset', async () => {
    const response = await api().app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/active-preset',
      payload: { presetId: 'mistral-v7-tekken' },
    });
    const payload = SetActiveSamplerPresetResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.sampler.activePresetId).toBe('mistral-v7-tekken');
  });

  it('PUT /sampler/active-preset returns 404 for an unknown preset', async () => {
    const response = await api().app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/active-preset',
      payload: { presetId: 'nope' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      code: 'sampler_preset_not_found',
      message: 'Предустановка не найдена: nope',
    });
  });

  it('PUT /sampler/active-preset rejects a non-string preset id with 400 validation_error', async () => {
    const { app, dataRoot } = api();
    const before = await snapshotDataRoot(dataRoot);
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/active-preset',
      payload: { presetId: 42 },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
    expect(await snapshotDataRoot(dataRoot)).toEqual(before);
  });
});

describe('Default preset on a fresh install', () => {
  const api = useTestApi();

  it('shows the contracts default sampling values for Default on a fresh install', async () => {
    const response = await api().app.inject({ method: 'GET', url: '/api/settings/overview' });

    expect(response.statusCode).toBe(200);
    const payload = SettingsOverviewResponseSchema.parse(response.json());
    expect(payload.sampler.activePresetId).toBe('default');
    expect(payload.sampler.presets).toEqual([{ id: 'default', name: 'Default', ...DEFAULT_SAMPLING_PARAMETERS }]);
  });

  it('saves the Default preset on a fresh install', async () => {
    const { app, settings } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/default',
      payload: { ...DEFAULT_SAMPLING_PARAMETERS, name: 'Default', temperature: 0.7 },
    });

    expect(response.statusCode).toBe(200);
    expect(SamplerPresetMutationResponseSchema.parse(response.json()).preset.temperature).toBe(0.7);
    expect(await settings.read()).toEqual({
      samplerPresets: [storedSamplerPreset('default', 'Default', { max_length: 'unlimited', temperature: 0.7 })],
    });
  });

  it('activates the Default preset on a fresh install', async () => {
    const { app, settings } = api();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/active-preset',
      payload: { presetId: 'default' },
    });

    expect(response.statusCode).toBe(200);
    expect(SetActiveSamplerPresetResponseSchema.parse(response.json()).sampler.activePresetId).toBe('default');
    expect(await settings.read()).toEqual({
      activePresetId: 'default',
      samplerPresets: [storedSamplerPreset('default', 'Default', { max_length: 'unlimited' })],
    });
  });

  it('keeps Default, still active, after the first created preset', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/settings/sampler/presets',
      payload: { ...BASE_PRESET, name: 'Ролевая' },
    });
    const { preset, sampler } = SamplerPresetMutationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(201);
    expect(sampler.presets.map((candidate) => candidate.id)).toEqual(['default', preset.id]);
    expect(sampler.activePresetId).toBe('default');
  });

  it('refuses to delete the only preset, the one it never stored', async () => {
    const { app, dataRoot } = api();
    const before = await snapshotDataRoot(dataRoot);
    const response = await app.inject({ method: 'DELETE', url: '/api/settings/sampler/presets/default' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'last_sampler_preset' });
    expect(await snapshotDataRoot(dataRoot)).toEqual(before);
  });
});

describe('hand-edited sampler presets', () => {
  const api = useTestApi();

  it('refuses to delete the last visible preset when a nameless entry is stored', async () => {
    const { app, dataRoot, settings } = api();
    await settings.writeRaw(
      textBytes(
        JSON.stringify({ samplerPresets: [storedSamplerPreset('only', 'Единственная'), { id: 'draft', name: '' }] }),
      ),
    );
    const before = await snapshotDataRoot(dataRoot);

    const response = await app.inject({ method: 'DELETE', url: '/api/settings/sampler/presets/only' });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'last_sampler_preset' });
    expect(await snapshotDataRoot(dataRoot)).toEqual(before);
  });

  it('keeps unknown keys of the updated preset, its neighbours and the document', async () => {
    const { app, settings } = api();
    const neighbour = { id: 'sosed', name: 'Сосед', temperature: 'горячо', xtc: { порог: 0.1 } };
    await settings.writeRaw(
      textBytes(
        JSON.stringify({
          futureModule: { flag: true },
          samplerPresets: [storedSamplerPreset('tuned', 'Настроенная', { mirostat: 2 }), neighbour],
        }),
      ),
    );

    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/tuned',
      payload: { ...BASE_PRESET, name: 'Настроенная', temperature: 0.4 },
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(await fs.readFile(settings.path, 'utf8'))).toEqual({
      futureModule: { flag: true },
      samplerPresets: [storedSamplerPreset('tuned', 'Настроенная', { mirostat: 2, temperature: 0.4 }), neighbour],
    });
  });

  it('saves the preset whose id has surrounding spaces, not the one with the trimmed id', async () => {
    const { app, settings } = api();
    const trimmed = storedSamplerPreset('x', 'Без пробелов');
    const spaced = storedSamplerPreset(' x ', 'С пробелами');
    await settings.write({ samplerPresets: [trimmed, spaced] });

    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings/sampler/presets/%20x%20',
      payload: { ...BASE_PRESET, name: 'С пробелами', temperature: 0.4 },
    });

    expect(response.statusCode).toBe(200);
    expect(SamplerPresetMutationResponseSchema.parse(response.json()).preset.id).toBe(' x ');
    expect(await settings.read()).toEqual({ samplerPresets: [trimmed, { ...spaced, temperature: 0.4 }] });
  });

  it('deletes the preset whose id has surrounding spaces, not the one with the trimmed id', async () => {
    const { app, settings } = api();
    const trimmed = storedSamplerPreset('x', 'Без пробелов');
    await settings.write({ samplerPresets: [trimmed, storedSamplerPreset(' x ', 'С пробелами')] });

    const response = await app.inject({ method: 'DELETE', url: '/api/settings/sampler/presets/%20x%20' });

    expect(response.statusCode).toBe(200);
    expect(DeleteSamplerPresetResponseSchema.parse(response.json()).sampler.presets.map(({ id }) => id)).toEqual(['x']);
    expect(await settings.read()).toEqual({ samplerPresets: [trimmed] });
  });
});
