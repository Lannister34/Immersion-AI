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

  it('fails when a chat references a stale sampler preset', () => {
    expect(() =>
      resolveChatGenerationSettings(settings, 'unbound-model', {
        ...emptyChatSettings,
        samplerPresetId: 'missing',
      }),
    ).toThrowError('Предустановка, выбранная для чата, не найдена: missing');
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
