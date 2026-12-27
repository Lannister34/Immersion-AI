import type { ChatMessageDto } from '@immersion/contracts/chats';
import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { chatSessionFixture } from '../../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../../test-support/settings-overview-fixture.js';
import { createPromptingModule, heuristicTokenCounter, type TokenCountOptions } from '../../prompting/index.js';
import type { ChatCompletionEndpoint } from './chat-completion-client.js';
import { buildChatReplyRequest, planChatReply } from './chat-reply-request.js';
import { PromptExceedsContextError } from './generation-errors.js';

const JOB_ID = '5f0c8a52-6f0b-4a39-9c1e-0a4f0f6f2f11';
const ENDPOINT: ChatCompletionEndpoint = {
  apiKey: null,
  apiKind: 'openai-compatible',
  baseUrl: 'http://127.0.0.1:6007',
  contextSize: 8192,
  model: 'Автор/Квен-7B.gguf',
};

interface RequestSetup {
  readonly preset?: Partial<SamplerPresetSummary>;
  readonly profile?: Partial<SettingsOverviewResponse['profile']>;
}

function createRequestPorts({ preset, profile = {} }: RequestSetup = {}) {
  const imageReads: string[] = [];
  const countOptions: (TokenCountOptions | undefined)[] = [];
  const calls = { contexts: 0, endpoints: 0, plans: 0, settings: 0 };
  const logs = createCapturingLogger();
  const settings = settingsOverviewFixture({
    profile,
    sampler: { activePresetId: 'default', presets: [samplerPresetFixture(preset)] },
  });
  const prompting = createPromptingModule({
    characters: { findCharacter: () => Promise.resolve(null) },
    lorebooks: { findLorebook: () => Promise.resolve(null) },
    scenarios: { findScenario: () => Promise.resolve(null) },
  });

  return {
    calls,
    countOptions,
    dependencies: {
      chats: {
        readChatAttachmentDataUrl: (_chatId: string, attachmentId: string) => {
          imageReads.push(attachmentId);

          return Promise.resolve(`data:image/png;base64,${attachmentId}`);
        },
      },
      logger: logs.logger,
      prompting: {
        loadChatPromptContext: (session: Parameters<typeof prompting.loadChatPromptContext>[0]) => {
          calls.contexts += 1;

          return prompting.loadChatPromptContext(session);
        },
        resolveChatReplyGenerationPlan: (input: Parameters<typeof prompting.resolveChatReplyGenerationPlan>[0]) => {
          calls.plans += 1;

          return prompting.resolveChatReplyGenerationPlan(input);
        },
      },
      providers: {
        resolveGenerationProviderEndpoint: () => {
          calls.endpoints += 1;

          return Promise.resolve(ENDPOINT);
        },
      },
      settings: {
        getSettingsOverview: () => {
          calls.settings += 1;

          return settings;
        },
      },
      tokenCounter: {
        countTokens: (texts: string[], options?: TokenCountOptions) => {
          countOptions.push(options);

          return heuristicTokenCounter.countTokens(texts, options);
        },
      },
    },
    imageReads,
    warnings: () => logs.lines.filter(({ level }) => level === 'warn'),
  };
}

function imageTurn(id: string, content: string): ChatMessageDto {
  return {
    attachments: [{ id: `${id}.png`, mimeType: 'image/png', url: `/api/chats/chat-1/attachments/${id}.png` }],
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    id,
    reasoning: null,
    role: 'user',
    stoppedAtTokenLimit: false,
  };
}

describe('buildChatReplyRequest', () => {
  it('reads the provider, the settings and the prompt context once and builds one plan', async () => {
    const { calls, dependencies } = createRequestPorts();

    await buildChatReplyRequest(chatSessionFixture({ messages: [imageTurn('m1', 'Что тут?')] }), dependencies);

    expect(calls).toEqual({ contexts: 1, endpoints: 1, plans: 1, settings: 1 });
  });

  it('sends the images of the kept messages only, and the instruction written for the subject of the chat last', async () => {
    const { dependencies, imageReads } = createRequestPorts({
      preset: { contextTrimStrategy: 'trim_start', maxTokens: 6144 },
      profile: { responseLanguage: 'ru' },
    });
    const session = chatSessionFixture({
      messages: [imageTurn('старая', 'Первая.'), imageTurn('новая', 'Вторая.')],
      systemPrompt: 'Ты — рассказчик.',
    });

    const request = await buildChatReplyRequest(session, dependencies, {
      buildTrailingInstruction: ({ settings, subject }) => `${subject.mode}/${settings.profile.responseLanguage}`,
    });

    expect(imageReads).toEqual(['новая.png']);
    expect(request).toMatchObject({ endpoint: ENDPOINT, maxTokens: 6144 });
    expect(request.messages).toEqual([
      { parts: [{ text: 'Ты — рассказчик.', type: 'text' }], role: 'system' },
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,новая.png' },
          { text: 'Вторая.', type: 'text' },
        ],
        role: 'user',
      },
      { parts: [{ text: 'plain/ru', type: 'text' }], role: 'user' },
    ]);
  });

  it('refuses a prompt that cannot fit before it warns or reads an image', async () => {
    const { dependencies, imageReads, warnings } = createRequestPorts({
      preset: { maxTokens: 8191 },
    });
    const session = chatSessionFixture({ characterId: 'Удалена.json', messages: [imageTurn('m1', 'Что тут?')] });

    await expect(buildChatReplyRequest(session, dependencies, { jobId: JOB_ID })).rejects.toBeInstanceOf(
      PromptExceedsContextError,
    );
    expect(imageReads).toEqual([]);
    expect(warnings()).toEqual([]);
  });

  it('warns once about the records it goes without, with the job it is built for', async () => {
    const { dependencies, warnings } = createRequestPorts();
    const session = chatSessionFixture({ characterId: 'Удалена.json', characterName: 'Ингрид' });

    await buildChatReplyRequest(session, dependencies, { jobId: JOB_ID });

    expect(warnings()).toEqual([
      expect.objectContaining({
        chatId: 'chat-1',
        jobId: JOB_ID,
        missingReferences: { characterId: 'Удалена.json', lorebookIds: [], scenarioId: null },
      }),
    ]);
  });

  it.each([
    { sent: true, streamingEnabled: true },
    { sent: false, streamingEnabled: false },
  ])('asks for a stream only when the settings enable it: $streamingEnabled', async ({ sent, streamingEnabled }) => {
    const { dependencies } = createRequestPorts({ profile: { streamingEnabled } });

    const request = await buildChatReplyRequest(chatSessionFixture(), dependencies, { onDelta: () => undefined });

    expect('onDelta' in request).toBe(sent);
  });

  it('never asks for a stream nobody listens to', async () => {
    const { dependencies } = createRequestPorts({ profile: { streamingEnabled: true } });

    expect(await buildChatReplyRequest(chatSessionFixture(), dependencies)).not.toHaveProperty('onDelta');
  });

  it('hands its signal to the token count and to the request, and reads no image after a cancel', async () => {
    const { countOptions, dependencies, imageReads } = createRequestPorts();
    const session = chatSessionFixture({ messages: [imageTurn('m1', 'Что тут?')] });
    const controller = new AbortController();

    const request = await buildChatReplyRequest(session, dependencies, { signal: controller.signal });
    controller.abort();

    expect(request.signal).toBe(controller.signal);
    expect(new Set(countOptions.map((options) => options?.signal))).toEqual(new Set([controller.signal]));
    imageReads.length = 0;
    await expect(buildChatReplyRequest(session, dependencies, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(imageReads).toEqual([]);
  });
});

describe('planChatReply', () => {
  it('plans without a provider, reports a prompt that cannot fit instead of refusing it, and logs nothing', async () => {
    const { calls, dependencies, warnings } = createRequestPorts({
      preset: { maxContextLength: 4096, maxTokens: 4095 },
    });
    const session = chatSessionFixture({ characterId: 'Удалена.json', messages: [imageTurn('m1', 'Что тут?')] });

    const { generationPlan, missingReferences } = await planChatReply(
      session,
      { contextSize: null, model: null },
      dependencies,
    );

    expect(generationPlan.prompt.diagnostics.budgetStatus).toBe('system-exceeds-budget');
    expect(generationPlan.effectiveSettings).toMatchObject({ modelName: null, samplerPresetSource: 'active_preset' });
    expect(missingReferences.characterId).toBe('Удалена.json');
    expect(warnings()).toEqual([]);
    expect(calls).toMatchObject({ contexts: 1, endpoints: 0 });
  });
});
