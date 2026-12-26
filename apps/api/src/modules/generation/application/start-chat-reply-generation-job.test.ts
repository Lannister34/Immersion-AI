import { setImmediate } from 'node:timers/promises';

import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { describe, expect, it } from 'vitest';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { FakeChatCompletionClient } from '../../../test-support/fake-chat-completion-client.js';
import { waitForSettledGenerationJob } from '../../../test-support/generation-jobs.js';
import { InMemoryChatSessions } from '../../../test-support/in-memory-chat-sessions.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { createPromptingModule, heuristicTokenCounter } from '../../prompting/index.js';
import { InMemoryGenerationJobRegistry } from '../infrastructure/in-memory-generation-job-registry.js';
import type { ChatCompletionClient, ChatCompletionEndpoint } from './chat-completion-client.js';
import { ProviderGenerationError } from './generation-errors.js';
import {
  type StartChatReplyGenerationJobDependencies,
  startChatReplyGenerationJob,
} from './start-chat-reply-generation-job.js';

const CHAT_ID = 'chat-in-memory';

const CONFIGURED_ENDPOINT: ChatCompletionEndpoint = {
  apiKey: null,
  apiKind: 'openai-compatible',
  baseUrl: 'http://127.0.0.1:6007',
  contextSize: null,
  model: 'настроенная-модель',
};

const SETTINGS: SettingsOverviewResponse = {
  profile: {
    messageFormatting: { actionsItalic: true, quotesHighlighted: false },
    responseLanguage: 'ru',
    streamingEnabled: false,
    systemPromptTemplate: '',
    thinkingEnabled: true,
    userName: 'Алексей',
    userPersona: '',
  },
  sampler: {
    activePresetId: 'active',
    modelBindingCount: 0,
    modelBindings: [],
    presets: [
      {
        contextTrimStrategy: 'trim_middle',
        id: 'active',
        maxContextLength: 8192,
        maxTokens: 600,
        minP: 0.02,
        name: 'Active',
        presencePenalty: 0,
        repeatPenalty: 1.05,
        repeatPenaltyRange: 2048,
        temperature: 0.65,
        topK: 0,
        topP: 1,
      },
    ],
  },
};

interface InMemoryPorts {
  readonly chats: InMemoryChatSessions;
  readonly dependencies: StartChatReplyGenerationJobDependencies;
}

function createInMemoryPorts(chatCompletionClient: ChatCompletionClient): InMemoryPorts {
  const clock = createManualClock({ start: new Date('2026-04-01T12:00:00.000Z'), stepMs: 0 });
  const chats = new InMemoryChatSessions();
  chats.create(CHAT_ID, '2026-04-01T11:00:00.000Z');
  const settings = { getSettingsOverview: () => SETTINGS };

  return {
    chats,
    dependencies: {
      chatCompletionClient,
      chats,
      clock,
      generationJobs: new InMemoryGenerationJobRegistry({ clock }),
      logger: createCapturingLogger().logger,
      prompting: createPromptingModule({
        characters: { findCharacter: () => Promise.resolve(null) },
        lorebooks: { findLorebook: () => Promise.resolve(null) },
        scenarios: { findScenario: () => Promise.resolve(null) },
      }),
      providers: { resolveGenerationProviderEndpoint: () => Promise.resolve(CONFIGURED_ENDPOINT) },
      settings,
      tokenCounter: heuristicTokenCounter,
      worldNotes: { scheduleUpdate: () => undefined },
    },
  };
}

interface HeldReplyWrite {
  readonly started: Promise<void>;
  release(): void;
}

function holdReplyWrites(chats: InMemoryChatSessions): HeldReplyWrite {
  const held = createDeferred();
  const started = createDeferred();
  const appendChatMessages = chats.appendChatMessages.bind(chats);
  const appendAssistantMessageContinuation = chats.appendAssistantMessageContinuation.bind(chats);

  chats.appendChatMessages = async (...args: Parameters<InMemoryChatSessions['appendChatMessages']>) => {
    if (args[1].some((message) => message.role === 'assistant')) {
      started.resolve();
      await held.promise;
    }

    return appendChatMessages(...args);
  };
  chats.appendAssistantMessageContinuation = async (
    ...args: Parameters<InMemoryChatSessions['appendAssistantMessageContinuation']>
  ) => {
    started.resolve();
    await held.promise;

    return appendAssistantMessageContinuation(...args);
  };

  return { release: () => held.resolve(), started: started.promise };
}

describe('startChatReplyGenerationJob', () => {
  it('lets a reply that is being saved finish when cancel arrives', async () => {
    const client = new FakeChatCompletionClient().reply({ content: 'Ответ уже сохраняется.' });
    const { chats, dependencies } = createInMemoryPorts(client);
    const write = holdReplyWrites(chats);

    const started = await startChatReplyGenerationJob(
      { chatId: CHAT_ID, message: 'Успеешь ответить?', mode: 'reply' },
      dependencies,
    );
    const settled = waitForSettledGenerationJob(dependencies.generationJobs, started.job.id);
    await write.started;

    expect(dependencies.generationJobs.cancel(started.job.id)?.status).toBe('running');

    write.release();

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect((await chats.getChatSession(CHAT_ID))?.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { content: 'Успеешь ответить?', role: 'user' },
      { content: 'Ответ уже сохраняется.', role: 'assistant' },
    ]);
  });

  it('lets a continuation that is being saved finish when cancel arrives', async () => {
    const client = new FakeChatCompletionClient().reply({ content: ' и продолжение.' });
    const { chats, dependencies } = createInMemoryPorts(client);
    await chats.appendChatMessages(CHAT_ID, [
      { content: 'Продолжай.', createdAt: '2026-04-01T11:30:00.000Z', role: 'user' },
      { content: 'Начало ответа', createdAt: '2026-04-01T11:31:00.000Z', role: 'assistant' },
    ]);
    const write = holdReplyWrites(chats);

    const started = await startChatReplyGenerationJob({ chatId: CHAT_ID, mode: 'continue' }, dependencies);
    const settled = waitForSettledGenerationJob(dependencies.generationJobs, started.job.id);
    await write.started;

    expect(dependencies.generationJobs.cancel(started.job.id)?.status).toBe('running');

    write.release();

    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect((await chats.getChatSession(CHAT_ID))?.messages.at(-1)).toMatchObject({
      content: 'Начало ответа и продолжение.',
      role: 'assistant',
    });
  });

  it('stops reading images and never asks the provider once the job is canceled', async () => {
    const client = new FakeChatCompletionClient().reply({ content: 'Не должно прийти.' });
    const { chats, dependencies } = createInMemoryPorts(client);
    const attachmentIds = ['1.png', '2.png', '3.png', '4.png', '5.png', '6.png'];
    const firstReads = createDeferred();
    const held = createDeferred();
    let readCount = 0;
    chats.readChatAttachmentDataUrl = async () => {
      readCount += 1;
      if (readCount === 4) {
        firstReads.resolve();
      }
      await held.promise;

      return 'data:image/png;base64,AAAA';
    };

    const started = await startChatReplyGenerationJob(
      { attachmentIds, chatId: CHAT_ID, message: 'Что на картинках?', mode: 'reply' },
      dependencies,
    );
    const settled = waitForSettledGenerationJob(dependencies.generationJobs, started.job.id);
    await firstReads.promise;
    dependencies.generationJobs.cancel(started.job.id);
    held.resolve();

    expect(await settled).toMatchObject({ status: 'canceled' });
    await setImmediate();
    expect(readCount).toBe(4);
    expect(client.requests).toEqual([]);
  });

  it('appends the reply and completes the job', async () => {
    const client = new FakeChatCompletionClient().reply({
      content: 'Добрый вечер, Алексей.',
      reasoning: 'Поздороваться.',
    });
    const { chats, dependencies } = createInMemoryPorts(client);

    const started = await startChatReplyGenerationJob(
      { chatId: CHAT_ID, message: 'Добрый вечер.', mode: 'reply' },
      dependencies,
    );
    const job = await waitForSettledGenerationJob(dependencies.generationJobs, started.job.id);

    expect(started.job.status).toBe('queued');
    expect(started.session.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { content: 'Добрый вечер.', role: 'user' },
    ]);
    expect(job).toMatchObject({ error: null, id: started.job.id, status: 'completed' });
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]).toMatchObject({
      endpoint: CONFIGURED_ENDPOINT,
      maxTokens: 600,
      messages: [{ parts: [{ text: 'Добрый вечер.', type: 'text' }], role: 'user' }],
    });
    expect((await chats.getChatSession(CHAT_ID))?.messages).toEqual([
      expect.objectContaining({ content: 'Добрый вечер.', createdAt: '2026-04-01T12:00:00.000Z', role: 'user' }),
      expect.objectContaining({ content: 'Добрый вечер, Алексей.', reasoning: 'Поздороваться.', role: 'assistant' }),
    ]);
  });

  it('marks the job failed with provider_generation_failed', async () => {
    const failingClient: ChatCompletionClient = {
      completeChat: () => Promise.reject(new ProviderGenerationError('Провайдер ответил 500.')),
    };
    const { chats, dependencies } = createInMemoryPorts(failingClient);

    const started = await startChatReplyGenerationJob(
      { chatId: CHAT_ID, message: 'Ты здесь?', mode: 'reply' },
      dependencies,
    );
    const job = await waitForSettledGenerationJob(dependencies.generationJobs, started.job.id);

    expect(job).toMatchObject({
      error: { code: 'provider_generation_failed', message: 'Провайдер ответил 500.' },
      status: 'failed',
    });
    expect((await chats.getChatSession(CHAT_ID))?.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { content: 'Ты здесь?', role: 'user' },
    ]);
  });
});
