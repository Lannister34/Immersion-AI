import { describe, expect, it } from 'vitest';
import { chatGenerationSettingsFixture } from '../../test-support/chat-generation-settings-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import { resolveChatGenerationSettings } from './application/resolve-chat-generation-settings.js';

const settings = settingsOverviewFixture({
  profile: { streamingEnabled: true },
  sampler: {
    activePresetId: 'active',
    modelBindingCount: 1,
    modelBindings: [
      {
        modelName: 'bound-model',
        presetId: 'bound',
      },
    ],
    presets: [
      samplerPresetFixture({
        id: 'active',
        minP: 0.02,
        name: 'Active',
        repeatPenalty: 1.05,
        repeatPenaltyRange: 2048,
        temperature: 0.7,
      }),
      samplerPresetFixture({
        contextTrimStrategy: 'trim_start',
        id: 'bound',
        maxContextLength: 4096,
        maxTokens: 500,
        minP: 0.03,
        name: 'Bound',
        presencePenalty: 0.1,
        repeatPenalty: 1.1,
        repeatPenaltyRange: 1024,
        temperature: 0.4,
        topK: 20,
        topP: 0.9,
      }),
      samplerPresetFixture({
        id: 'chat',
        maxContextLength: 2048,
        maxTokens: 300,
        minP: 0.04,
        name: 'Chat',
        presencePenalty: 0.2,
        repeatPenalty: 1.2,
        repeatPenaltyRange: 512,
        temperature: 0.2,
        topK: 40,
        topP: 0.8,
      }),
    ],
  },
});

const emptyChatSettings = chatGenerationSettingsFixture();

describe('resolveChatGenerationSettings', () => {
  it('uses a chat-selected sampler preset before a model-bound preset', () => {
    const resolved = resolveChatGenerationSettings(settings, 'bound-model', {
      ...emptyChatSettings,
      samplerPresetId: 'chat',
    });

    expect(resolved).toMatchObject({
      modelBindingPresetId: null,
      samplerPreset: {
        id: 'chat',
      },
      samplerPresetSource: 'chat_preset',
      sampling: {
        maxContextLength: 2048,
        maxTokens: 300,
        temperature: 0.2,
      },
    });
  });

  it.each([
    { inherited: { id: 'bound', source: 'model_binding' }, modelName: 'bound-model' },
    { inherited: { id: 'bound', source: 'model_binding' }, modelName: ' bound-model ' },
    { inherited: { id: 'active', source: 'active_preset' }, modelName: 'model-with-deleted-preset' },
    { inherited: { id: 'active', source: 'active_preset' }, modelName: 'unbound-model' },
    { inherited: { id: 'active', source: 'active_preset' }, modelName: null },
  ])('names the preset the chat would inherit for the model $modelName, whatever the chat chose', ({
    inherited,
    modelName,
  }) => {
    const withDeletedBinding = {
      ...settings,
      sampler: {
        ...settings.sampler,
        modelBindings: [
          ...settings.sampler.modelBindings,
          { modelName: 'model-with-deleted-preset', presetId: 'missing' },
        ],
      },
    };

    for (const samplerPresetId of [null, 'chat', 'missing', inherited.id]) {
      const chosen = { ...emptyChatSettings, samplerPresetId };

      expect(resolveChatGenerationSettings(withDeletedBinding, modelName, chosen).inheritedSamplerPreset).toEqual(
        inherited,
      );
    }
  });

  it('uses a model-bound preset before the active preset', () => {
    const resolved = resolveChatGenerationSettings(settings, 'bound-model', emptyChatSettings);

    expect(resolved).toMatchObject({
      modelBindingPresetId: 'bound',
      samplerPreset: {
        id: 'bound',
      },
      samplerPresetSource: 'model_binding',
    });
  });

  it.each([
    { modelName: 'bound-model', presetId: 'bound', source: 'model_binding' },
    { modelName: 'unbound-model', presetId: 'active', source: 'active_preset' },
    { modelName: null, presetId: 'active', source: 'active_preset' },
  ])('falls back to the $source for the model $modelName and reports the deleted chat preset', ({
    modelName,
    presetId,
    source,
  }) => {
    const resolved = resolveChatGenerationSettings(settings, modelName, {
      ...emptyChatSettings,
      samplerPresetId: 'missing',
    });

    expect(resolved).toMatchObject({
      ignoredChatSamplerPresetId: 'missing',
      samplerPreset: { id: presetId },
      samplerPresetSource: source,
    });
  });

  it('reports no ignored preset when the chat chose none or its preset exists', () => {
    const inherited = resolveChatGenerationSettings(settings, 'bound-model', emptyChatSettings);
    const chosen = resolveChatGenerationSettings(settings, 'bound-model', {
      ...emptyChatSettings,
      samplerPresetId: 'chat',
    });

    expect(inherited.ignoredChatSamplerPresetId).toBeNull();
    expect(chosen.ignoredChatSamplerPresetId).toBeNull();
  });

  it('applies chat sampling overrides field by field over the selected preset', () => {
    const resolved = resolveChatGenerationSettings(settings, 'bound-model', {
      ...emptyChatSettings,
      sampling: {
        ...emptyChatSettings.sampling,
        maxContextLength: 1024,
        maxTokens: 128,
        temperature: 0.55,
      },
    });

    expect(resolved.appliedChatOverrides).toMatchObject({
      maxContextLength: true,
      maxTokens: true,
      temperature: true,
      topP: false,
    });
    expect(resolved.sampling).toMatchObject({
      maxContextLength: 1024,
      maxTokens: 128,
      temperature: 0.55,
      topP: 0.9,
    });
  });
});
