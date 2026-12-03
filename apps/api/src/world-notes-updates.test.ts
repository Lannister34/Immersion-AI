import {
  type ChatSessionDto,
  ChatWorldNotesResponseSchema,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  UploadChatAttachmentResponseSchema,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import {
  StartChatReplyGenerationJobResponseSchema,
  type WorldNotesUpdateStatusDto,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createDeferred } from './test-support/deferred.js';
import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { createManualTimers, type ManualTimers } from './test-support/manual-timers.js';
import { buildPng } from './test-support/png-image.js';
import type { ProviderChatRequestFixture } from './test-support/provider-chat-request-fixture-schema.js';
import { ProviderChatRequestFixtureSchema } from './test-support/provider-chat-request-fixture-schema.js';
import { openAiChatStream } from './test-support/provider-responses.js';
import type { RecordedHttpRequest } from './test-support/recorded-http-request.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import type { TestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const BUILT_IN_ID = 'builtin-game-master-by-image';
const NOTES_REQUEST_MARK = 'You are the note keeper of this roleplay now';
const STORY = 'Ингрид открывает дверь маяка.';
const FIRST_NOTES = '## Персонажи\n- Ингрид — смотритель маяка. 🌫️';
const SECOND_NOTES = `${FIRST_NOTES}\n- У Ингрид повязка на левом глазу.`;
const USER_EDIT = 'Правка игрока: Ингрид — дочь капитана.';
const SILENCE_TIMEOUT_MS = 60_000;

const ThinkingSwitchSchema = z.looseObject({
  chat_template_kwargs: z.looseObject({ enable_thinking: z.boolean() }).optional(),
});

type ProviderAnswer = (request: RecordedHttpRequest) => Response | Promise<Response>;

interface HeldAnswer {
  readonly aborted: Promise<void>;
  readonly started: Promise<void>;
  release(content: string): void;
}

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

function providerRequest(request: RecordedHttpRequest): ProviderChatRequestFixture {
  return request.json(ProviderChatRequestFixtureSchema);
}

function isNotesRequest(request: RecordedHttpRequest): boolean {
  return JSON.stringify(providerRequest(request).messages.at(-1)).includes(NOTES_REQUEST_MARK);
}

function systemText(request: RecordedHttpRequest): string {
  const system = providerRequest(request).messages[0];
  return typeof system?.content === 'string' ? system.content : '';
}

function useWorldNotesApi(): {
  api: () => TestApi;
  answers: () => ProviderAnswer[];
  silenceTimersArmed: () => number;
  timers: () => ManualTimers;
} {
  let manualTimers = createManualTimers();
  let silenceTimersArmed = 0;
  const api = useTestApi({
    overrides: {
      worldNotesTimers: {
        clearTimeout: (handle) => manualTimers.clearTimeout(handle),
        setTimeout: (callback, delayMs) => {
          if (delayMs === SILENCE_TIMEOUT_MS) silenceTimersArmed += 1;
          return manualTimers.setTimeout(callback, delayMs);
        },
      },
      worldNotesUpdateTiming: { resumeDelayMs: 0, silenceTimeoutMs: SILENCE_TIMEOUT_MS },
    },
  });
  let notesAnswers: ProviderAnswer[] = [];

  beforeEach(async () => {
    manualTimers = createManualTimers();
    silenceTimersArmed = 0;
    notesAnswers = [];
    await api().settings.write({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'vision-model', url: PROVIDER_URL } },
      userName: 'Вера',
    });
    api().http.on('POST', COMPLETIONS_URL, (request) => {
      if (!isNotesRequest(request)) return completion(STORY);
      const answer = notesAnswers.shift();
      return answer ? answer(request) : completion('NO_CHANGES');
    });
  });

  return {
    answers: () => notesAnswers,
    api,
    silenceTimersArmed: () => silenceTimersArmed,
    timers: () => manualTimers,
  };
}

function holdAnswer(answers: ProviderAnswer[]): HeldAnswer {
  const started = createDeferred();
  const aborted = createDeferred();
  const released = createDeferred<string>();

  answers.push(
    (request) =>
      new Promise<Response>((resolve, reject) => {
        started.resolve();
        if (request.signal?.aborted) {
          aborted.resolve();
          reject(request.signal.reason);
          return;
        }
        request.signal?.addEventListener(
          'abort',
          () => {
            aborted.resolve();
            reject(request.signal?.reason);
          },
          { once: true },
        );
        void released.promise.then((content) => resolve(completion(content)));
      }),
  );

  return { aborted: aborted.promise, release: released.resolve, started: started.promise };
}

function chatHelpers(api: () => TestApi) {
  async function createChat(payload: Record<string, unknown> = { systemPromptId: BUILT_IN_ID }): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload });
    expect(response.statusCode).toBe(201);
    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function sendMessage(chatId: string, message: string, attachmentIds: string[] = []): Promise<void> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { attachmentIds, chatId, message },
    });
    expect(response.statusCode).toBe(200);
  }

  async function readSession(chatId: string): Promise<ChatSessionDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    return GetChatSessionResponseSchema.parse(response.json());
  }

  async function readStatus(chatId: string): Promise<WorldNotesUpdateStatusDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/generation/world-notes/${chatId}` });
    expect(response.statusCode).toBe(200);
    return WorldNotesUpdateStatusResponseSchema.parse(response.json()).status;
  }

  async function waitForUpdate(chatId: string): Promise<WorldNotesUpdateStatusDto> {
    return vi.waitFor(
      async () => {
        const status = await readStatus(chatId);
        expect(['idle', 'failed']).toContain(status.state);
        return status;
      },
      { interval: 5, timeout: 5_000 },
    );
  }

  function notesRequests(): RecordedHttpRequest[] {
    return api().http.requests.filter(isNotesRequest);
  }

  async function runReplyJob(url: string, payload: Record<string, unknown>): Promise<void> {
    const response = await api().app.inject({ method: 'POST', url, payload });
    expect(response.statusCode).toBe(202);
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    await waitForGenerationJob(api(), job.id, 'completed');
  }

  return { createChat, notesRequests, readSession, readStatus, runReplyJob, sendMessage, waitForUpdate };
}

describe('automatic world notes updates', () => {
  const { answers, api } = useWorldNotesApi();
  const { createChat, notesRequests, readSession, readStatus, runReplyJob, sendMessage, waitForUpdate } =
    chatHelpers(api);

  async function chatWithFirstNotes(): Promise<string> {
    const chatId = await createChat();
    answers().push(() => completion(FIRST_NOTES));
    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    await waitForUpdate(chatId);
    return chatId;
  }

  it('writes notes after the first reply with no user action, from the same context, images and thinking off', async () => {
    const chatId = await createChat();
    const upload = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/attachments`,
      payload: { contentBase64: buildPng().toString('base64'), mimeType: 'image/png' },
    });
    const attachment = UploadChatAttachmentResponseSchema.parse(upload.json()).attachment;
    answers().push(() => completion(FIRST_NOTES));

    await sendMessage(chatId, 'Что на картинке?', [attachment.id]);
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect((await readSession(chatId)).worldNotes).toMatchObject({
      behindTranscript: false,
      coveredMessageCount: 2,
      revision: 1,
      text: FIRST_NOTES,
      updatedBy: 'model',
    });
    const [replyRequest, notesRequest] = api().http.requests;
    if (replyRequest === undefined || notesRequest === undefined) throw new Error('Expected two provider requests.');
    expect(isNotesRequest(replyRequest)).toBe(false);
    expect(isNotesRequest(notesRequest)).toBe(true);
    expect(systemText(notesRequest)).toBe(systemText(replyRequest));
    expect(JSON.stringify(providerRequest(notesRequest).messages)).toContain('image_url');
    expect(notesRequest.json(ThinkingSwitchSchema).chat_template_kwargs?.enable_thinking).toBe(false);
    expect(providerRequest(notesRequest)).toMatchObject({ max_tokens: 3072, stream: true });
    expect(providerRequest(notesRequest).temperature).toBeLessThanOrEqual(0.3);
  });

  it('updates the notes after a later reply and sends the current notes with every request', async () => {
    const chatId = await chatWithFirstNotes();
    answers().push(() => completion(SECOND_NOTES));

    await sendMessage(chatId, 'Я спрашиваю про повязку.');
    await waitForUpdate(chatId);

    expect((await readSession(chatId)).worldNotes).toMatchObject({
      coveredMessageCount: 4,
      revision: 2,
      text: SECOND_NOTES,
    });
    const secondReply = api().http.requests.filter((request) => !isNotesRequest(request))[1];
    expect(secondReply && systemText(secondReply)).toContain(FIRST_NOTES);
    expect(systemText(notesRequests()[1] ?? notesRequests()[0]!)).toContain(FIRST_NOTES);
  });

  it.each([
    { mode: 'a reply job', url: '/api/generation/chat-reply-jobs', payload: { message: 'Я поднимаюсь по лестнице.' } },
    { mode: 'a continuation', url: '/api/generation/chat-reply-jobs', payload: { mode: 'continue' } },
    { mode: 'a regeneration', url: '/api/generation/chat-reply-jobs/regenerate', payload: {} },
  ])('updates the notes after $mode', async ({ payload, url }) => {
    const chatId = await chatWithFirstNotes();
    answers().push(() => completion(SECOND_NOTES));

    await runReplyJob(url, { ...payload, chatId });
    await vi.waitFor(() => expect(notesRequests()).toHaveLength(2), { interval: 5, timeout: 5_000 });
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect((await readSession(chatId)).worldNotes).toMatchObject({ behindTranscript: false, text: SECOND_NOTES });
    expect(notesRequests()).toHaveLength(2);
  });

  it('keeps text and revision when the model finds nothing new, and stops being behind', async () => {
    const chatId = await chatWithFirstNotes();

    await sendMessage(chatId, 'Я молчу.');
    await waitForUpdate(chatId);

    expect((await readSession(chatId)).worldNotes).toMatchObject({
      behindTranscript: false,
      coveredMessageCount: 4,
      revision: 1,
      text: FIRST_NOTES,
    });
  });

  it.each([
    {
      answer: () => completion('Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH + 1)),
      case: 'writes past the cap',
      error: `Заметки получились длиннее ${WORLD_NOTES_TEXT_MAX_LENGTH} символов`,
    },
    {
      answer: () => Response.json({ error: 'provider failed' }, { status: 500 }),
      case: 'fails',
      error: 'Provider returned HTTP 500',
    },
  ])('keeps the old notes and reports a failure when the model $case', async ({ answer, error }) => {
    const chatId = await createChat();
    answers().push(answer);

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status.state).toBe('failed');
    expect(status.error).toContain(error);
    expect((await readSession(chatId)).worldNotes).toMatchObject({ behindTranscript: true, revision: 0, text: '' });
  });

  it('gives way to a message the user sends during an update, then covers the whole transcript', async () => {
    const chatId = await createChat();
    const held = holdAnswer(answers());
    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    await held.started;
    answers().push(() => completion(SECOND_NOTES));

    await sendMessage(chatId, 'Я вхожу.');
    await held.aborted;
    await waitForUpdate(chatId);

    expect((await readSession(chatId)).messages).toHaveLength(4);
    expect((await readSession(chatId)).worldNotes).toMatchObject({ coveredMessageCount: 4, text: SECOND_NOTES });
  });

  it('never stores model notes computed before a user edit, and gives the edit to the next update', async () => {
    const chatId = await createChat();
    const held = holdAnswer(answers());
    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    await held.started;
    const save = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/world-notes`,
      payload: { expectedRevision: 0, pinned: '', text: USER_EDIT },
    });
    expect(ChatWorldNotesResponseSchema.parse(save.json()).worldNotes.revision).toBe(1);
    answers().push(() => completion(`${USER_EDIT}\n${FIRST_NOTES}`));

    held.release('Устаревшие заметки');
    await waitForUpdate(chatId);

    const notes = (await readSession(chatId)).worldNotes;
    expect(notes).toMatchObject({ revision: 2, text: `${USER_EDIT}\n${FIRST_NOTES}`, updatedBy: 'model' });
    expect(notesRequests()).toHaveLength(2);
    expect(systemText(notesRequests()[1]!)).toContain(USER_EDIT);
  });

  async function fillNotesToTheirCaps(chatId: string): Promise<void> {
    const save = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/world-notes`,
      payload: {
        expectedRevision: 0,
        pinned: 'П'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH),
        text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
      },
    });
    expect(save.statusCode).toBe(200);
  }

  it('updates notes filled to their caps with its own answer room at the default context', async () => {
    const chatId = await createChat();
    await fillNotesToTheirCaps(chatId);
    answers().push(() => completion(FIRST_NOTES));

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect(providerRequest(notesRequests()[0]!).max_tokens).toBe(3072);
    expect((await readSession(chatId)).worldNotes.text).toBe(FIRST_NOTES);
  });

  it('falls back to the reply room of the chat when its own answer room does not fit a small context', async () => {
    await api().settings.patch({
      activePresetId: 'small',
      modelPresetMap: {},
      samplerPresets: [storedSamplerPreset('small', 'Small', { max_context_length: 4096, max_length: 512 })],
    });
    const chatId = await createChat();
    await fillNotesToTheirCaps(chatId);
    answers().push(() => completion(FIRST_NOTES));

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect(providerRequest(notesRequests()[0]!).max_tokens).toBe(512);
    expect((await readSession(chatId)).worldNotes.text).toBe(FIRST_NOTES);
  });

  it('refreshes on request even when the notes cover the whole transcript', async () => {
    const chatId = await chatWithFirstNotes();
    answers().push(() => completion(SECOND_NOTES));

    const refresh = await api().app.inject({ method: 'POST', url: `/api/generation/world-notes/${chatId}/refresh` });
    expect(refresh.statusCode).toBe(202);
    await waitForUpdate(chatId);

    expect((await readSession(chatId)).worldNotes).toMatchObject({ revision: 2, text: SECOND_NOTES });
    expect(notesRequests()).toHaveLength(2);
  });

  it('asks nothing of the model for a chat whose notes are off, even on a refresh', async () => {
    const chatId = await createChat({});

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const refresh = await api().app.inject({ method: 'POST', url: `/api/generation/world-notes/${chatId}/refresh` });

    expect(refresh.statusCode).toBe(202);
    expect(WorldNotesUpdateStatusResponseSchema.parse(refresh.json()).status.state).toBe('idle');
    expect(await readStatus(chatId)).toMatchObject({ finishedAt: null, state: 'idle' });
    expect(api().http.requests).toHaveLength(1);
  });

  it('answers 404 for a refresh of a chat that does not exist and idle for its status', async () => {
    const refresh = await api().app.inject({ method: 'POST', url: '/api/generation/world-notes/missing-chat/refresh' });

    expect(refresh.statusCode).toBe(404);
    expect(await readStatus('missing-chat')).toMatchObject({ error: null, state: 'idle' });
  });
});

describe('a world notes update whose model falls silent', () => {
  const { answers, api, silenceTimersArmed, timers } = useWorldNotesApi();
  const { createChat, readSession, sendMessage, waitForUpdate } = chatHelpers(api);

  it('restarts the silence timer on every streamed piece, so a model that keeps writing is not cut', async () => {
    const chatId = await createChat();
    const pieces = ['## Персонажи\n', '- Ингрид — смотритель маяка.', ' 🌫️'];
    answers().push(() => openAiChatStream(pieces.map((content) => ({ content }))));

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect((await readSession(chatId)).worldNotes.text).toBe(FIRST_NOTES);
    expect(silenceTimersArmed()).toBe(1 + pieces.length);
  });

  it('is stopped and reported as failed, keeping the old notes', async () => {
    const chatId = await createChat();
    const held = holdAnswer(answers());

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    await held.started;
    expect(timers().fire(SILENCE_TIMEOUT_MS)).toBe(1);
    await held.aborted;
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: 'Модель слишком долго молчала, заметки не обновлены.', state: 'failed' });
    expect((await readSession(chatId)).worldNotes).toMatchObject({ revision: 0, text: '' });
  });
});
