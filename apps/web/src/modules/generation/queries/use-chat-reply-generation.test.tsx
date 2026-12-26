import type { ChatMessageAttachmentDto } from '@immersion/contracts/chats';
import type { GenerationJobDto } from '@immersion/contracts/generation';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { ApiError } from '../../../shared/api/api-error';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { buildReplyJob } from '../../../test-support/generation-job-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { type HeldReplyStart, type ReplyJobServer, serveReplyJobs } from '../../../test-support/serve-reply-jobs';
import { type EventSourceStub, stubEventSource } from '../../../test-support/stub-event-source';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../../chats/data';
import type { ChatReplyJobRequest, SendMessageRequest } from '../api/chat-reply-job-request';
import { chatReplyPromptPreviewQueryOptions } from './chat-reply-prompt-preview-query';
import {
  chatGenerationJobsQueryKey,
  chatGenerationJobsQueryOptions,
  generationJobsQueryKey,
} from './generation-jobs-query';
import { useChatReplyGeneration } from './use-chat-reply-generation';
import { useGenerationReadiness } from './use-generation-readiness';

const CHAT_ID = 'chat-1';
const OTHER_CHAT_ID = 'chat-2';
const OTHER_TRANSCRIPT = ['Другой чат'];
const HELLO: SendMessageRequest = { attachments: [], kind: 'reply', message: 'Кто смотрит за маяком?' };

interface ChatProps {
  chatId: string;
}

const PICTURE: ChatMessageAttachmentDto = {
  id: 'picture.png',
  mimeType: 'image/png',
  url: `/api/chats/${CHAT_ID}/attachments/picture.png`,
};

const FIRST_JOB = buildReplyJob(CHAT_ID, 1);
const NEXT_JOB = buildReplyJob(CHAT_ID, 2);
const TRANSCRIPT = ['Что на маяке?', 'Прежний ответ'];
const SESSION_PATH = `/api/chats/${CHAT_ID}`;

function serveChat(jobs: GenerationJobDto[] = []): ReplyJobServer {
  const server = serveReplyJobs({ [CHAT_ID]: TRANSCRIPT, [OTHER_CHAT_ID]: OTHER_TRANSCRIPT });
  server.jobs = jobs;
  return server;
}

function useChat(chatId: string) {
  return {
    generation: useChatReplyGeneration(chatId),
    jobs: useQuery(chatGenerationJobsQueryOptions(chatId)),
    preview: useQuery(chatReplyPromptPreviewQueryOptions(chatId)),
    readiness: useGenerationReadiness(),
    session: useQuery(chatSessionQueryOptions(chatId)),
  };
}

async function renderChat(chatId = CHAT_ID, queryClient?: QueryClient) {
  const rendered = await renderHookWithProviders((props: ChatProps) => useChat(props.chatId), {
    initialProps: { chatId },
    ...(queryClient ? { queryClient } : {}),
  });
  const { result } = rendered;
  await waitFor(() => expect(result.current.session.isSuccess).toBe(true));
  await waitFor(() => expect(result.current.preview.isSuccess).toBe(true));
  await waitFor(() => expect(result.current.jobs.isSuccess).toBe(true));
  await waitFor(() => expect(result.current.readiness.availability.isBlocked).toBe(false));

  return {
    ...rendered,
    generation: () => result.current.generation,
    messages: () => result.current.session.data?.messages.map((message) => message.content),
    previewedMessageCount: () => result.current.preview.data?.diagnostics.transcriptMessageCount,
    refetchJobs: () => act(() => rendered.queryClient.invalidateQueries({ queryKey: generationJobsQueryKey })),
    request: (request: ChatReplyJobRequest) => {
      const requested = { failure: undefined as unknown };
      act(() => {
        result.current.generation.request(request).catch((error: unknown) => {
          requested.failure = error;
        });
      });
      return requested;
    },
  };
}

function heldStart(server: ReplyJobServer, order: number): Promise<HeldReplyStart> {
  return waitFor(() => {
    const start = server.starts[order - 1];
    if (!start) throw new Error(`Start ${order} was not requested.`);
    return start;
  });
}

async function renderStreamingChat(eventSources: EventSourceStub) {
  const chat = await renderChat();
  await waitFor(() => expect(eventSources.opened).toHaveLength(1));

  return {
    ...chat,
    streamDelta: (job: GenerationJobDto, delta: string, channel = 'reply') =>
      act(() => eventSources.latest().emit('chat.reply.delta', { channel, delta, job })),
    streamSavedReply: (job: GenerationJobDto, transcript: string[]) =>
      act(() => {
        const completed = { ...job, status: 'completed' };
        const stream = eventSources.latest();
        stream.emit('chat.session.updated', { job: completed, session: buildChatSession(CHAT_ID, transcript) });
        stream.emit('generation.job.updated', { job: completed });
      }),
  };
}

describe('useChatReplyGeneration request', () => {
  it('sends an image-only message, shows its images in the optimistic bubble and rolls it back on failure', async () => {
    const server = serveChat();
    const chat = await renderChat();
    server.isSessionHeld = true;

    const sent = chat.request({ attachments: [PICTURE], kind: 'reply', message: '' });

    const start = await heldStart(server, 1);
    expect(start.body).toEqual({ attachmentIds: [PICTURE.id], chatId: CHAT_ID, message: '', mode: 'reply' });
    await waitFor(() => expect(chat.generation().isSendingMessage).toBe(true));
    expect(chat.result.current.session.data?.messages.at(-1)).toMatchObject({
      attachments: [PICTURE],
      content: '',
      role: 'user',
    });

    act(() => start.refuse(503, 'provider_unavailable', 'Модель недоступна.'));

    await waitFor(() => expect(sent.failure).toBeInstanceOf(ApiError));
    await waitFor(() => expect(chat.messages()).toEqual(TRANSCRIPT));
    await waitFor(() => expect(chat.generation().isSendingMessage).toBe(false));
  });

  it('shows the saved message from the start answer without reading the session again', async () => {
    stubEventSource();
    const server = serveChat();
    const chat = await renderChat();

    chat.request(HELLO);
    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, HELLO.message]));
    const start = await heldStart(server, 1);
    act(() => void start.accept());

    await waitFor(() => expect(chat.generation().activeJob).toBeDefined());
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
    expect(chat.messages()).toEqual([...TRANSCRIPT, HELLO.message]);
    expect(chat.result.current.session.data?.messages.at(-1)?.id).toBe(`${CHAT_ID}:3`);
    expect(server.reads(SESSION_PATH)).toBe(1);
  });

  it.each(['answer', 'continue'] as const)('%s adds nothing to the transcript and is not a send', async (kind) => {
    const server = serveChat();
    const chat = await renderChat();

    chat.request({ kind });

    const start = await heldStart(server, 1);
    expect(start.body).toEqual({ chatId: CHAT_ID, mode: kind });
    await waitFor(() => expect(chat.generation().isPending).toBe(true));
    expect(chat.generation().isSendingMessage).toBe(false);
    expect(chat.messages()).toEqual(TRANSCRIPT);
  });

  it.each([
    { kind: 'regenerate' },
    { attachments: [], kind: 'reply', message: 'Кто там?' },
  ] satisfies ChatReplyJobRequest[])('a refused $kind reads the transcript, the jobs and readiness again', async (request) => {
    const server = serveChat();
    const chat = await renderChat();
    const readinessReads = server.reads('/api/generation/readiness');
    chat.request(request);
    const start = await heldStart(server, 1);

    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Из другой вкладки'];
    server.jobs = [FIRST_JOB];
    stubEventSource();
    act(() => start.refuse(409, 'active_generation_job_exists', 'В этом чате уже идёт генерация.'));

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Из другой вкладки']));
    await waitFor(() => expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id));
    await waitFor(() => expect(server.reads('/api/generation/readiness')).toBe(readinessReads + 1));
  });

  it('an error from a failed send disappears when a later regenerate succeeds', async () => {
    stubEventSource();
    const server = serveChat();
    const chat = await renderChat();
    chat.request(HELLO);
    const send = await heldStart(server, 1);
    act(() => send.refuse(503, 'provider_unavailable', 'Модель недоступна.'));
    await waitFor(() => expect(chat.generation().error).not.toBeNull());

    chat.request({ kind: 'regenerate' });
    await waitFor(() => expect(chat.generation().error).toBeNull());
    const regenerate = await heldStart(server, 2);
    act(() => void regenerate.accept());

    await waitFor(() => expect(chat.generation().activeJob).toBeDefined());
    expect(chat.generation().error).toBeNull();
  });

  it('a start answered after the hook moved to another chat stays with its own chat', async () => {
    const eventSources = stubEventSource();
    const server = serveChat();
    const chat = await renderChat();
    chat.request(HELLO);
    const start = await heldStart(server, 1);

    chat.rerender({ chatId: OTHER_CHAT_ID });
    await waitFor(() => expect(chat.messages()).toEqual(OTHER_TRANSCRIPT));
    expect(chat.generation().isPending).toBe(false);
    act(() => void start.accept());

    await waitFor(() =>
      expect(chat.queryClient.getQueryData(chatGenerationJobsQueryKey(CHAT_ID))).toHaveProperty('items.length', 1),
    );
    expect(chat.messages()).toEqual(OTHER_TRANSCRIPT);
    expect(chat.generation()).toMatchObject({ activeJob: undefined, error: null, isPending: false });
    expect(eventSources.opened).toHaveLength(0);
  });

  it('a start refused after its chat was closed leaves the open chat alone and heals its own', async () => {
    const server = serveChat();
    const closed = await renderChat();
    closed.request(HELLO);
    const start = await heldStart(server, 1);
    closed.unmount();
    const open = await renderChat(OTHER_CHAT_ID, closed.queryClient);

    act(() => start.refuse(503, 'provider_unavailable', 'Модель недоступна.'));

    await waitFor(() =>
      expect(closed.queryClient.getQueryData(chatSessionQueryKey(CHAT_ID))).toHaveProperty('messages.length', 2),
    );
    expect(open.messages()).toEqual(OTHER_TRANSCRIPT);
    expect(open.generation().error).toBeNull();
  });
});

describe('useChatReplyGeneration cancel', () => {
  it('a cancel reads the transcript once and keeps the reply that a regenerate was replacing', async () => {
    const eventSources = stubEventSource();
    const server = serveChat();
    const chat = await renderChat();
    chat.request({ kind: 'regenerate' });
    const start = await heldStart(server, 1);
    act(() => void start.accept());
    await waitFor(() => expect(eventSources.opened).toHaveLength(1));
    expect(chat.messages()).toEqual(TRANSCRIPT);
    expect(server.reads(SESSION_PATH)).toBe(1);

    act(() => chat.generation().cancel());

    await waitFor(() => expect(chat.generation().isPending).toBe(false));
    await waitFor(() => expect(chat.queryClient.isFetching()).toBe(0));
    expect(chat.messages()).toEqual(TRANSCRIPT);
    expect(server.reads(SESSION_PATH)).toBe(2);
  });

  it('a cancel that came too late brings the finished reply, also when the chat was closed meanwhile', async () => {
    stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderChat();
    await waitFor(() => expect(chat.generation().activeJob).toBeDefined());
    const answer = createDeferred<void>();
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Успевший ответ'];
    server.answerCancel = () => {
      answer.resolve();
      return Response.json({ job: { ...FIRST_JOB, status: 'completed' } });
    };

    act(() => chat.generation().cancel());
    chat.unmount();
    await answer.promise;

    await waitFor(() => expect(chat.queryClient.getQueryState(chatSessionQueryKey(CHAT_ID))?.isInvalidated).toBe(true));
  });

  it('a failed cancel is reported only while its job runs', async () => {
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);
    server.answerCancel = () => Response.json({ code: 'internal_error', message: 'Сбой.' }, { status: 500 });

    act(() => chat.generation().cancel());
    await waitFor(() => expect(chat.generation().error).not.toBeNull());
    expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id);
    server.jobs = [NEXT_JOB, { ...FIRST_JOB, status: 'completed' }];
    await chat.refetchJobs();

    await waitFor(() => expect(chat.generation().activeJob?.id).toBe(NEXT_JOB.id));
    expect(chat.generation().error).toBeNull();
  });
});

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
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Новый от');
    expect(chat.previewedMessageCount()).toBe(2);

    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Новый ответ'];
    chat.streamSavedReply(FIRST_JOB, [...TRANSCRIPT, 'Новый ответ']);

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Новый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
    expect(server.reads(SESSION_PATH)).toBe(1);
    expect(chat.generation().activeJob).toBeUndefined();
    expect(chat.generation().streamedReply).toBe('');
  });

  it('a stale jobs answer that calls a finished job running does not bring its text back', async () => {
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Новая мысль', 'reasoning');
    chat.streamDelta(FIRST_JOB, 'Новый ответ');
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Новый ответ'];
    chat.streamSavedReply(FIRST_JOB, [...TRANSCRIPT, 'Новый ответ']);
    await waitFor(() => expect(chat.generation().activeJob).toBeUndefined());

    await chat.refetchJobs();
    await waitFor(() => expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id));

    expect(chat.generation().streamedReply).toBe('');
    expect(chat.generation().streamedReasoning).toBe('');
  });

  it('a reply after an API restart does not start with the text of the lost job', async () => {
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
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
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);
    chat.streamDelta(FIRST_JOB, 'Отменённый обрывок');

    act(() => chat.generation().cancel());
    await waitFor(() => expect(chat.generation().isPending).toBe(false));
    chat.request({ kind: 'regenerate' });
    const start = await heldStart(server, 1);
    server.jobs = [];
    const job = start.accept();
    await waitFor(() => expect(eventSources.opened).toHaveLength(2));
    expect(chat.generation().streamedReply).toBe('');
    chat.streamDelta(job, 'Другой ответ');

    expect(chat.generation().streamedReply).toBe('Другой ответ');
    expect(chat.messages()).toEqual(TRANSCRIPT);
  });

  it('a job that ends while its stream is lost still brings the saved reply into the transcript', async () => {
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);

    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => eventSources.latest().fail());

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    expect(chat.generation().isStreamLost).toBe(false);
  });

  it('a reopened stream that reports the job completed refreshes the transcript and the prompt preview', async () => {
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);

    await loseStreamAndReconnect(eventSources);
    expect(chat.generation().activeJob?.id).toBe(FIRST_JOB.id);
    expect(chat.previewedMessageCount()).toBe(2);
    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => eventSources.latest().emit('generation.job.snapshot', { job: { ...FIRST_JOB, status: 'completed' } }));

    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
  });

  it('a final job event after a malformed saved reply refreshes the transcript and the prompt preview', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const eventSources = stubEventSource();
    const server = serveChat([FIRST_JOB]);
    const chat = await renderStreamingChat(eventSources);

    server.jobs = [{ ...FIRST_JOB, status: 'completed' }];
    server.transcripts[CHAT_ID] = [...TRANSCRIPT, 'Сохранённый ответ'];
    act(() => {
      eventSources.latest().emitText('chat.session.updated', '{"session":{"messages":["Сохранённый');
      eventSources.latest().emit('generation.job.updated', { job: { ...FIRST_JOB, status: 'completed' } });
    });

    expect(warn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(chat.messages()).toEqual([...TRANSCRIPT, 'Сохранённый ответ']));
    await waitFor(() => expect(chat.previewedMessageCount()).toBe(3));
  });
});
