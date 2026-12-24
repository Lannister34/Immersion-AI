import type { ChatMessageAttachmentDto, ChatSessionDto } from '@immersion/contracts/chats';
import type { GenerationJobDto } from '@immersion/contracts/generation';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { buildRunningJob } from '../../../test-support/generation-job-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { type EventSourceStub, stubEventSource } from '../../../test-support/stub-event-source';
import { stubFetch } from '../../../test-support/stub-fetch';
import { disabledWorldNotes } from '../../../test-support/world-notes-fixture';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../../chats/queries/chat-session-query';
import { chatReplyPromptPreviewQueryOptions } from './chat-reply-prompt-preview-query';
import { chatGenerationJobsQueryKey } from './generation-jobs-query';
import { useChatReplyGeneration } from './use-chat-reply-generation';

const CHAT_ID = 'chat-1';

const PICTURE: ChatMessageAttachmentDto = {
  id: 'picture.png',
  mimeType: 'image/png',
  url: `/api/chats/${CHAT_ID}/attachments/picture.png`,
};

const SESSION: ChatSessionDto = {
  characterAvatarUrl: null,
  characterId: null,
  characterName: null,
  chat: {
    characterAvatarUrl: null,
    characterId: null,
    characterName: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    id: CHAT_ID,
    lastMessagePreview: 'Привет!',
    lorebookIds: [],
    messageCount: 1,
    scenarioId: null,
    scenarioName: null,
    title: 'Маяк',
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  generationSettings: {
    additionalInstructions: null,
    samplerPresetId: null,
    sampling: {
      contextTrimStrategy: null,
      maxContextLength: null,
      maxTokens: null,
      minP: null,
      presencePenalty: null,
      repeatPenalty: null,
      repeatPenaltyRange: null,
      temperature: null,
      topK: null,
      topP: null,
    },
    systemPrompt: null,
    systemPromptOrigin: null,
  },
  lorebookIds: [],
  messages: [
    {
      attachments: [],
      content: 'Привет!',
      createdAt: '2026-11-01T10:00:00.000Z',
      id: 'message-1',
      reasoning: null,
      role: 'assistant',
      stoppedAtTokenLimit: false,
    },
  ],
  scenarioId: null,
  scenarioName: null,
  userName: 'User',
  worldNotes: disabledWorldNotes(),
};

interface HeldStart {
  body: Promise<unknown>;
  fail: () => void;
}

function holdStartRequest(): HeldStart {
  let resolveBody: (body: unknown) => void = () => undefined;
  let respond: (response: Response) => void = () => undefined;
  const body = new Promise<unknown>((resolve) => {
    resolveBody = resolve;
  });

  stubFetch().mockImplementation((input, init) => {
    const url = String(input);
    if (url.includes('/api/generation/jobs')) {
      return Promise.resolve(Response.json({ items: [] }));
    }
    if (url.endsWith('/api/generation/chat-reply-jobs') && init?.method === 'POST') {
      resolveBody(JSON.parse(String(init.body)));
      return new Promise<Response>((resolve) => {
        respond = resolve;
      });
    }
    return new Promise<Response>(() => {});
  });

  return {
    body,
    fail: () =>
      respond(Response.json({ code: 'provider_unavailable', message: 'Модель недоступна.' }, { status: 503 })),
  };
}

describe('useChatReplyGeneration start', () => {
  it('sends an image-only message, shows its images in the optimistic bubble and rolls it back on failure', async () => {
    const held = holdStartRequest();
    const { queryClient, result } = await renderHookWithProviders(() => useChatReplyGeneration(CHAT_ID));
    queryClient.setQueryData(chatSessionQueryKey(CHAT_ID), SESSION);

    let started: Promise<unknown> = Promise.resolve();
    act(() => {
      started = result.current.start('', [PICTURE]);
    });

    expect(await held.body).toEqual({ attachmentIds: [PICTURE.id], chatId: CHAT_ID, message: '', mode: 'reply' });
    await waitFor(() => expect(result.current.isSendingMessage).toBe(true));
    expect(queryClient.getQueryData<ChatSessionDto>(chatSessionQueryKey(CHAT_ID))?.messages.at(-1)).toMatchObject({
      attachments: [PICTURE],
      content: '',
      role: 'user',
    });

    await act(async () => {
      held.fail();
      await started.catch(() => undefined);
    });

    await expect(started).rejects.toThrow();
    expect(queryClient.getQueryData(chatSessionQueryKey(CHAT_ID))).toEqual(SESSION);
    await waitFor(() => expect(result.current.isSendingMessage).toBe(false));
  });
});

const FIRST_JOB = buildRunningJob(CHAT_ID, '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b');
const NEXT_JOB: GenerationJobDto = {
  ...buildRunningJob(CHAT_ID, '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'),
  createdAt: '2026-12-04T10:05:00.000Z',
};
const TRANSCRIPT = ['Что на маяке?', 'Прежний ответ'];

interface GenerationServer {
  isSessionHeld: boolean;
  jobs: GenerationJobDto[];
  transcript: string[];
}

function serveGeneration(): GenerationServer {
  const server: GenerationServer = { isSessionHeld: false, jobs: [FIRST_JOB], transcript: TRANSCRIPT };

  stubFetch().mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === '/api/generation/jobs') {
      return Response.json({ items: server.jobs });
    }
    if (pathname === `/api/chats/${CHAT_ID}`) {
      return server.isSessionHeld
        ? new Promise<Response>(() => {})
        : Response.json(buildChatSession(CHAT_ID, server.transcript));
    }
    if (pathname === '/api/generation/chat-reply-preview') {
      return Response.json(
        buildChatReplyPromptPreview({
          budgetStatus: 'fits',
          maxContextLength: 8192,
          maxTokens: 512,
          transcriptMessageCount: server.transcript.length,
          trimmedMessageCount: 0,
        }),
      );
    }
    if (pathname === `/api/generation/jobs/${FIRST_JOB.id}/cancel`) {
      server.jobs = [{ ...FIRST_JOB, status: 'canceled' }];
      return Response.json({ job: server.jobs[0] });
    }
    if (pathname === '/api/generation/chat-reply-jobs/regenerate') {
      server.jobs = [NEXT_JOB];
      return Response.json({ job: NEXT_JOB, session: buildChatSession(CHAT_ID, server.transcript) });
    }
    throw new Error(`Unexpected ${init?.method ?? 'GET'} ${pathname}`);
  });

  return server;
}

async function renderStreamingChat(eventSources: EventSourceStub) {
  const { queryClient, result } = await renderHookWithProviders(() => ({
    generation: useChatReplyGeneration(CHAT_ID),
    preview: useQuery(chatReplyPromptPreviewQueryOptions(CHAT_ID)),
    session: useQuery(chatSessionQueryOptions(CHAT_ID)),
  }));
  await waitFor(() => expect(eventSources.opened).toHaveLength(1));
  await waitFor(() => expect(result.current.session.isSuccess).toBe(true));
  await waitFor(() => expect(result.current.preview.isSuccess).toBe(true));

  return {
    generation: () => result.current.generation,
    messages: () => result.current.session.data?.messages.map((message) => message.content),
    previewedMessageCount: () => result.current.preview.data?.diagnostics.transcriptMessageCount,
    refetchJobs: () => act(() => queryClient.invalidateQueries({ queryKey: chatGenerationJobsQueryKey(CHAT_ID) })),
    streamDelta: (job: GenerationJobDto, delta: string, channel = 'reply') =>
      act(() => eventSources.latest().emit('chat.reply.delta', { channel, delta, job })),
    streamSavedReply: (job: GenerationJobDto, transcript: string[]) =>
      act(() =>
        eventSources.latest().emit('chat.session.updated', {
          job: { ...job, status: 'completed' },
          session: buildChatSession(CHAT_ID, transcript),
        }),
      ),
  };
}

async function loseStreamAndReconnect(eventSources: EventSourceStub): Promise<void> {
  const openedBefore = eventSources.opened.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  act(() => eventSources.latest().fail());
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  vi.useRealTimers();

  expect(eventSources.opened).toHaveLength(openedBefore + 1);
}

describe('useChatReplyGeneration streamed reply', () => {
  it('a finished reply is shown from its event without a refetch and refreshes the prompt preview', async () => {
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Новый от');
    expect(chat.previewedMessageCount()).toBe(2);

    server.isSessionHeld = true;
    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcript = [...TRANSCRIPT, 'Новый ответ'];
    chat.streamSavedReply(FIRST_JOB, server.transcript);

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Новый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
    expect(chat.generation().activeJob).toBeUndefined();
    expect(chat.generation().streamedReply).toBe('');
  });

  it('a stale jobs answer that calls a finished job running does not bring its text back', async () => {
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Новая мысль', 'reasoning');
    chat.streamDelta(FIRST_JOB, 'Новый ответ');
    server.transcript = [...TRANSCRIPT, 'Новый ответ'];
    chat.streamSavedReply(FIRST_JOB, server.transcript);
    await waitFor(() => expect(chat.generation().activeJob).toBeUndefined());

    await chat.refetchJobs();
    await waitFor(() => expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id));

    expect(chat.generation().streamedReply).toBe('');
    expect(chat.generation().streamedReasoning).toBe('');
  });

  it('a reply after an API restart does not start with the text of the lost job', async () => {
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Старая мысль', 'reasoning');
    chat.streamDelta(FIRST_JOB, 'Старый обрывок');
    expect(chat.generation().streamedReply).toBe('Старый обрывок');

    server.jobs = [];
    act(() => eventSources.latest().fail());
    await waitFor(() => expect(chat.generation().activeJob).toBeUndefined());
    server.jobs = [NEXT_JOB];
    await chat.refetchJobs();
    await waitFor(() => expect(eventSources.opened).toHaveLength(2));
    chat.streamDelta(NEXT_JOB, 'Новый ответ');

    expect(chat.generation().streamedReply).toBe('Новый ответ');
    expect(chat.generation().streamedReasoning).toBe('');
  });

  it('a regenerate after a cancel streams only its own text and leaves the old reply in the transcript', async () => {
    const eventSources = stubEventSource();
    serveGeneration();
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Отменённый обрывок');

    act(() => chat.generation().cancel());
    await waitFor(() => expect(chat.generation().isPending).toBe(false));
    await act(async () => {
      await chat.generation().regenerate();
    });
    await waitFor(() => expect(eventSources.opened).toHaveLength(2));
    expect(chat.generation().streamedReply).toBe('');
    chat.streamDelta(NEXT_JOB, 'Другой ответ');

    expect(chat.generation().streamedReply).toBe('Другой ответ');
    expect(chat.messages()).toEqual(TRANSCRIPT);
  });

  it('a job that ends while its stream is lost still brings the saved reply into the transcript', async () => {
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);

    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcript = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => eventSources.latest().fail());

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    expect(chat.generation().isStreamLost).toBe(false);
  });

  it('a reopened stream that reports the job completed refreshes the transcript and the prompt preview', async () => {
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);

    await loseStreamAndReconnect(eventSources);
    expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id);
    expect(chat.previewedMessageCount()).toBe(2);
    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcript = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => eventSources.latest().emit('generation.job.snapshot', { job: { ...FIRST_JOB, status: 'completed' } }));

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
  });

  it('a final job event after a malformed saved reply refreshes the transcript and the prompt preview', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const eventSources = stubEventSource();
    const server = serveGeneration();
    const chat = await renderStreamingChat(eventSources);

    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcript = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => {
      eventSources.latest().emitText('chat.session.updated', '{"session":{"messages":["Сохранённый');
      eventSources.latest().emit('generation.job.updated', { job: { ...FIRST_JOB, status: 'completed' } });
    });

    expect(warn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
  });
});
