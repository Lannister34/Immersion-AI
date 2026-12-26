import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import type { GenerationJobDto } from '@immersion/contracts/generation';
import { describe, expect, it, vi } from 'vitest';
import { apiProblems } from '../../../composition/api-problems.js';
import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { createGenerationJobRegistry } from '../../../test-support/create-generation-job-registry.js';
import { createDeferred } from '../../../test-support/deferred.js';
import { waitForSettledGenerationJob } from '../../../test-support/generation-jobs.js';
import { createManualClock } from '../../../test-support/manual-clock.js';
import { useTestApi } from '../../../test-support/use-test-api.js';
import { ChatTranscriptChangedError } from '../../chats/index.js';
import { heuristicTokenCounter } from '../../prompting/index.js';
import { InMemoryGenerationJobRegistry } from '../infrastructure/in-memory-generation-job-registry.js';
import type { ChatCompletionClient, ChatCompletionResponse } from './chat-completion-client.js';
import type { CreateChatReplyGenerationJobInput } from './generation-job-registry.js';
import { regenerateChatReplyJob } from './regenerate-chat-reply-job.js';

class ClaimRacingGenerationJobRegistry extends InMemoryGenerationJobRegistry {
  writeOnClaimDone: Promise<unknown> = Promise.resolve();

  constructor(private readonly writeOnClaim: () => Promise<unknown>) {
    super({
      clock: createManualClock(),
      describeFailure: (error) => apiProblems.map(error),
      logger: createCapturingLogger().logger,
    });
  }

  override createChatReplyJob(input: CreateChatReplyGenerationJobInput): GenerationJobDto {
    const job = super.createChatReplyJob(input);

    this.writeOnClaimDone = this.writeOnClaim();

    return job;
  }
}

describe('regenerateChatReplyJob', () => {
  const api = useTestApi({ fixture: 'smoke' });

  it('keeps the old reply and fails the job when the transcript changes after the job is claimed', async () => {
    const { chats, prompting, providers, settings } = api().modules;
    const completion = createDeferred<ChatCompletionResponse>();
    const completeChat = vi.fn<ChatCompletionClient['completeChat']>(() => completion.promise);
    const created = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { title: 'Regenerate race' },
    });
    const { chat } = CreateChatResponseSchema.parse(created.json());
    await chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи анекдот.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    const registry = new ClaimRacingGenerationJobRegistry(() =>
      chats.appendChatMessages(chat.id, [
        { role: 'user', content: 'Я успел написать раньше.', createdAt: '2026-01-01T00:00:02.000Z' },
      ]),
    );

    const started = await regenerateChatReplyJob(
      { chatId: chat.id },
      {
        chatCompletionClient: { completeChat },
        chats,
        clock: createManualClock(),
        generationJobs: registry,
        logger: api().logs.logger,
        prompting,
        providers,
        settings,
        tokenCounter: heuristicTokenCounter,
        worldNotes: { scheduleUpdate: () => undefined },
      },
    );
    await registry.writeOnClaimDone;
    const settled = waitForSettledGenerationJob(registry, started.job.id);
    completion.resolve({
      content: 'Бармен говорит: «Мы улиток не обслуживаем».',
      finishReason: 'stop',
      reasoning: '',
      usage: null,
    });

    expect(await settled).toMatchObject({
      error: {
        code: 'chat_changed_during_generation',
        message: 'Чат изменился во время генерации — ответ не был сохранён.',
      },
      status: 'failed',
    });
    expect(started.session.messages.map(({ content }) => content)).toEqual(['Расскажи анекдот.']);
    expect((await chats.getChatSession(chat.id))?.messages.map(({ content, role }) => ({ content, role }))).toEqual([
      { role: 'user', content: 'Расскажи анекдот.' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.' },
      { role: 'user', content: 'Я успел написать раньше.' },
    ]);
    expect(completeChat).toHaveBeenCalledTimes(1);
  });

  it('lets a regenerated reply that is being saved finish when cancel arrives', async () => {
    const { chats, prompting, providers, settings } = api().modules;
    const replaceStarted = createDeferred();
    const releaseReplace = createDeferred();
    const registry = createGenerationJobRegistry();
    const created = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { title: 'Regenerate commit' },
    });
    const { chat } = CreateChatResponseSchema.parse(created.json());
    await chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи анекдот.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    const chatsHeldAtReplace: typeof chats = {
      ...chats,
      replaceTrailingAssistantMessages: async (chatId, replacement) => {
        replaceStarted.resolve();
        await releaseReplace.promise;

        return chats.replaceTrailingAssistantMessages(chatId, replacement);
      },
    };

    const started = await regenerateChatReplyJob(
      { chatId: chat.id },
      {
        chatCompletionClient: {
          completeChat: () =>
            Promise.resolve({
              content: 'Через неделю улитка возвращается.',
              finishReason: 'stop',
              reasoning: '',
              usage: null,
            }),
        },
        chats: chatsHeldAtReplace,
        clock: createManualClock(),
        generationJobs: registry,
        logger: api().logs.logger,
        prompting,
        providers,
        settings,
        tokenCounter: heuristicTokenCounter,
        worldNotes: { scheduleUpdate: () => undefined },
      },
    );
    await replaceStarted.promise;
    const settled = waitForSettledGenerationJob(registry, started.job.id);

    expect(registry.cancel(started.job.id)?.status).toBe('running');
    releaseReplace.resolve();
    expect(await settled).toMatchObject({ error: null, status: 'completed' });
    expect((await chats.getChatSession(chat.id))?.messages.map(({ content }) => content)).toEqual([
      'Расскажи анекдот.',
      'Через неделю улитка возвращается.',
    ]);
  });

  it('refuses to start, with no job and the transcript kept, when the chat changes between its two reads', async () => {
    const { chats, prompting, providers, settings } = api().modules;
    const completeChat = vi.fn<ChatCompletionClient['completeChat']>();
    const registry = createGenerationJobRegistry();
    const created = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { title: 'Regenerate read race' },
    });
    const { chat } = CreateChatResponseSchema.parse(created.json());
    await chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи анекдот.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    const chatsChangedBeforeTheCut: typeof chats = {
      ...chats,
      getChatSessionPrefix: async (chatId, query) => {
        await chats.appendChatMessages(chatId, [
          { role: 'user', content: 'Я успел написать раньше.', createdAt: '2026-01-01T00:00:02.000Z' },
        ]);

        return chats.getChatSessionPrefix(chatId, query);
      },
    };

    await expect(
      regenerateChatReplyJob(
        { chatId: chat.id },
        {
          chatCompletionClient: { completeChat },
          chats: chatsChangedBeforeTheCut,
          clock: createManualClock(),
          generationJobs: registry,
          logger: api().logs.logger,
          prompting,
          providers,
          settings,
          tokenCounter: heuristicTokenCounter,
          worldNotes: { scheduleUpdate: () => undefined },
        },
      ),
    ).rejects.toBeInstanceOf(ChatTranscriptChangedError);
    expect(registry.list({ chatId: chat.id })).toEqual([]);
    expect((await chats.getChatSession(chat.id))?.messages.map(({ content }) => content)).toEqual([
      'Расскажи анекдот.',
      'Заходит как-то улитка в бар.',
      'Я успел написать раньше.',
    ]);
    expect(completeChat).not.toHaveBeenCalled();
  });
});
