import fs from 'node:fs/promises';
import path from 'node:path';

import {
  BranchChatResponseSchema,
  type ChatSessionDto,
  ChatWorldNotesResponseSchema,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  ImportChatResponseSchema,
  UploadChatAttachmentResponseSchema,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import {
  StartChatReplyGenerationJobResponseSchema,
  type WorldNotesUpdateStatusDto,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';
import { LorebookDetailResponseSchema } from '@immersion/contracts/lorebooks';
import { beforeEach, describe, expect, it } from 'vitest';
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
import { waitForWorldNotesUpdate } from './test-support/world-notes-updates.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const BUILT_IN_ID = 'builtin-game-master-by-image';
const NOTES_REQUEST_MARK = 'You are the note keeper of this roleplay now';
const STORY = 'Ингрид открывает дверь маяка.';
const FIRST_NOTES = '## Персонажи\n- Ингрид — смотритель маяка. 🌫️';
const SECOND_NOTES = `${FIRST_NOTES}\n- У Ингрид повязка на левом глазу.`;
const FIRST_ANSWER = 'SET Персонажи\n- Ингрид — смотритель маяка. 🌫️';
const SECOND_ANSWER = 'SET Персонажи\n- Ингрид — смотритель маяка. 🌫️\n- У Ингрид повязка на левом глазу.';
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
  let storyReplies = 0;

  beforeEach(async () => {
    manualTimers = createManualTimers();
    silenceTimersArmed = 0;
    notesAnswers = [];
    storyReplies = 0;
    await api().settings.write({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'vision-model', url: PROVIDER_URL } },
      userName: 'Вера',
    });
    api().http.on('POST', COMPLETIONS_URL, (request) => {
      if (!isNotesRequest(request)) {
        storyReplies += 1;
        return completion(`${STORY} Ход ${storyReplies}.`);
      }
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

  function waitForUpdate(chatId: string): Promise<WorldNotesUpdateStatusDto> {
    return waitForWorldNotesUpdate(api().modules.generation.worldNotesUpdates, chatId);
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
    answers().push(() => completion(FIRST_ANSWER));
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
    answers().push(() => completion(FIRST_ANSWER));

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
    answers().push(() => completion(SECOND_ANSWER));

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
    answers().push(() => completion(SECOND_ANSWER));

    await runReplyJob(url, { ...payload, chatId });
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
      answer: () =>
        completion(`ADD Нити\n${Array.from({ length: 7 }, (_, line) => `- ${line}${'Ж'.repeat(990)}`).join('\n')}`),
      case: 'writes past the cap and cannot shorten its notes',
      error: `Заметки получились длиннее ${WORLD_NOTES_TEXT_MAX_LENGTH} символов`,
    },
    {
      answer: () => completion('Ингрид — смотритель маяка.'),
      case: 'answers without edit commands',
      error: 'Модель ответила не правками заметок',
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
    answers().push(() => completion(SECOND_ANSWER));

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
    answers().push(() => completion(FIRST_ANSWER));

    held.release('ADD Нити\n- Устаревшие заметки');
    await waitForUpdate(chatId);

    const notes = (await readSession(chatId)).worldNotes;
    expect(notes).toMatchObject({ revision: 2, text: `${USER_EDIT}\n\n${FIRST_NOTES}`, updatedBy: 'model' });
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
    answers().push(
      () => completion(FIRST_ANSWER),
      () => completion('REMOVE Прочее'),
    );

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect(notesRequests().map((request) => providerRequest(request).max_tokens)).toEqual([3072, 3072]);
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
    answers().push(
      () => completion(FIRST_ANSWER),
      () => completion('REMOVE Прочее'),
    );

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    expect(providerRequest(notesRequests()[0]!).max_tokens).toBe(512);
    expect((await readSession(chatId)).worldNotes.text).toBe(FIRST_NOTES);
  });

  async function chatWithLorebook(doorEntryRepeats: number): Promise<string> {
    const lorebook = await api().app.inject({
      method: 'POST',
      url: '/api/lorebooks',
      payload: {
        entries: [
          { content: 'Маяк. '.repeat(600).trim(), keys: ['маяк'], priority: 5 },
          { content: 'Дверь. '.repeat(doorEntryRepeats).trim(), keys: ['дверь'], priority: 1 },
        ],
        name: 'Гавань',
      },
    });
    expect(lorebook.statusCode, lorebook.body).toBe(201);
    return createChat({ lorebookIds: [LorebookDetailResponseSchema.parse(lorebook.json()).lorebook.id] });
  }

  async function enableNotes(chatId: string): Promise<void> {
    const response = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/world-notes/enabled`,
      payload: { enabled: true },
    });
    expect(response.statusCode).toBe(200);
  }

  it('reads the messages and lorebook entries of the reply when its own answer room would cost an entry', async () => {
    await api().settings.patch({
      activePresetId: 'small',
      modelPresetMap: {},
      samplerPresets: [storedSamplerPreset('small', 'Small', { max_context_length: 6144, max_length: 512 })],
    });
    const chatId = await chatWithLorebook(1000);
    for (let turn = 1; turn <= 5; turn += 1) {
      await sendMessage(chatId, `Ход ${turn}. ${'Волна. '.repeat(230).trim()}`);
    }
    await enableNotes(chatId);
    answers().push(() => completion(FIRST_ANSWER));

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    const [replyRequest, notesRequest] = api().http.requests.slice(-2);
    if (replyRequest === undefined || notesRequest === undefined) throw new Error('Expected two provider requests.');
    const replyMessages = providerRequest(replyRequest).messages;
    expect(replyMessages).toHaveLength(12);
    expect(systemText(replyRequest)).toContain('- (дверь): Дверь.');
    expect(isNotesRequest(notesRequest)).toBe(true);
    expect(providerRequest(notesRequest).messages.slice(0, replyMessages.length)).toEqual(replyMessages);
    expect(providerRequest(notesRequest).max_tokens).toBe(512);
    expect((await readSession(chatId)).worldNotes).toMatchObject({ behindTranscript: false, coveredMessageCount: 12 });
  });

  it.each([
    { additionalInstructions: null, entries: ['маяк'], room: 'is smaller' },
    { additionalInstructions: 'Туман. '.repeat(2170).trim(), entries: [], room: 'cannot hold the request at all' },
  ])('gives up lorebook entries in its own answer room when the reply room of the chat $room', async ({
    additionalInstructions,
    entries,
  }) => {
    await api().settings.patch({
      activePresetId: 'long-replies',
      modelPresetMap: {},
      samplerPresets: [
        storedSamplerPreset('long-replies', 'Long replies', { max_context_length: 8192, max_length: 4096 }),
      ],
    });
    const chatId = await chatWithLorebook(2800);
    const { generationSettings } = await readSession(chatId);
    const saved = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/generation-settings`,
      payload: { ...generationSettings, additionalInstructions },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    await enableNotes(chatId);
    answers().push(() => completion(FIRST_ANSWER));

    await sendMessage(chatId, 'Я стучу в дверь маяка.');
    const status = await waitForUpdate(chatId);

    expect(status).toMatchObject({ error: null, state: 'idle' });
    const [notesRequest] = notesRequests();
    if (notesRequest === undefined) throw new Error('Expected a notes request.');
    expect(['маяк', 'дверь'].filter((key) => systemText(notesRequest).includes(`- (${key}): `))).toEqual(entries);
    expect(providerRequest(notesRequest).max_tokens).toBe(3072);
  });

  it('refreshes on request even when the notes cover the whole transcript', async () => {
    const chatId = await chatWithFirstNotes();
    answers().push(() => completion(SECOND_ANSWER));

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

const StoredHeaderSchema = z.looseObject({ world_notes: z.looseObject({}) });
const StoredHistorySchema = z.looseObject({
  history: z.looseObject({ snapshots: z.array(z.looseObject({ coverage: z.unknown() })) }),
});

function notesAfterReply(reply: number): string {
  return `## Нити\n- Факт, открытый в ответе ${reply}.`;
}

function answerAfterReply(reply: number): string {
  return `SET Нити\n- Факт, открытый в ответе ${reply}.`;
}

describe('world notes following the transcript', () => {
  const { answers, api } = useWorldNotesApi();
  const { createChat, notesRequests, readSession, runReplyJob, sendMessage, waitForUpdate } = chatHelpers(api);

  async function chatWithNotesAfterReplies(replies: number): Promise<string> {
    const chatId = await createChat();
    for (let reply = 1; reply <= replies; reply += 1) {
      answers().push(() => completion(answerAfterReply(reply)));
      await sendMessage(chatId, `Мой ход ${reply}.`);
      await waitForUpdate(chatId);
    }
    expect((await readSession(chatId)).worldNotes.text).toBe(notesAfterReply(replies));
    return chatId;
  }

  async function deleteMessage(chatId: string, index: number, mode?: 'from-here'): Promise<ChatSessionDto> {
    const response = await api().app.inject({
      method: 'DELETE',
      url: `/api/chats/${chatId}/messages/${index}${mode ? `?mode=${mode}` : ''}`,
    });
    expect(response.statusCode).toBe(200);
    return z.object({ session: GetChatSessionResponseSchema }).parse(response.json()).session;
  }

  async function editMessage(chatId: string, index: number, content: string): Promise<ChatSessionDto> {
    const response = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${chatId}/messages/${index}`,
      payload: { content },
    });
    expect(response.statusCode).toBe(200);
    return z.object({ session: GetChatSessionResponseSchema }).parse(response.json()).session;
  }

  async function saveNotes(chatId: string, text: string, pinned: string): Promise<ChatSessionDto> {
    const { worldNotes } = await readSession(chatId);
    const response = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/world-notes`,
      payload: { expectedRevision: worldNotes.revision, pinned, text },
    });
    expect(response.statusCode).toBe(200);
    return ChatWorldNotesResponseSchema.parse(response.json());
  }

  async function branch(chatId: string, throughMessageIndex: number): Promise<ChatSessionDto> {
    const response = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chatId}/branch`,
      payload: { throughMessageIndex },
    });
    expect(response.statusCode).toBe(201);
    return readSession(BranchChatResponseSchema.parse(response.json()).chat.id);
  }

  function chatFilePath(chatId: string): string {
    return path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);
  }

  async function rewriteStoredNotes(
    chatId: string,
    rewrite: (notes: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<void> {
    const [headerLine = '', ...messageLines] = (await fs.readFile(chatFilePath(chatId), 'utf8')).split(/\r?\n/u);
    const header = StoredHeaderSchema.parse(JSON.parse(headerLine));
    const nextHeader = { ...header, world_notes: rewrite(header.world_notes) };
    await fs.writeFile(chatFilePath(chatId), [JSON.stringify(nextHeader), ...messageLines].join('\n'));
  }

  it('rolls back step by step as replies are deleted, and keeps the pinned part', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    await saveNotes(chatId, notesAfterReply(3), 'Игрок — археолог Вера.');
    const revision = (await readSession(chatId)).worldNotes.revision;

    const afterReplyDeleted = await deleteMessage(chatId, 6);
    const afterQuestionDeleted = await deleteMessage(chatId, 5);
    const afterSecondReplyDeleted = await deleteMessage(chatId, 4);

    expect(afterReplyDeleted.worldNotes).toMatchObject({
      behindTranscript: true,
      coveredMessageCount: 4,
      pinned: 'Игрок — археолог Вера.',
      revision: revision + 1,
      text: notesAfterReply(2),
      updatedBy: 'model',
    });
    expect(afterQuestionDeleted.worldNotes).toMatchObject({ behindTranscript: false, revision: revision + 1 });
    expect(afterSecondReplyDeleted.worldNotes).toMatchObject({
      coveredMessageCount: 2,
      pinned: 'Игрок — археолог Вера.',
      revision: revision + 2,
      text: notesAfterReply(1),
    });
    expect((await deleteMessage(chatId, 2, 'from-here')).worldNotes).toMatchObject({
      coveredMessageCount: null,
      pinned: 'Игрок — археолог Вера.',
      revision: revision + 3,
      text: '',
      updatedBy: null,
    });
  });

  it('keeps the notes when an early reply is edited, and never rolls back to the version written from it', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    const before = (await readSession(chatId)).worldNotes;

    const edited = await editMessage(chatId, 2, 'Маяк давно заброшен.');
    const cut = await deleteMessage(chatId, 4, 'from-here');

    expect(edited.worldNotes).toEqual(before);
    expect(cut.worldNotes).toMatchObject({ behindTranscript: true, text: '' });
  });

  it('rolls the notes back before the regenerated reply is written, and updates them from the new reply', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    answers().push(() => completion('ADD Нити\n- Новый ответ.'));

    await runReplyJob('/api/generation/chat-reply-jobs/regenerate', { chatId });
    await waitForUpdate(chatId);

    const replies = api().http.requests.filter((request) => !isNotesRequest(request));
    const regenerated = replies.at(-1);
    expect(regenerated && systemText(regenerated)).toContain(notesAfterReply(2));
    expect(regenerated && systemText(regenerated)).not.toContain(notesAfterReply(3));
    expect((await readSession(chatId)).worldNotes).toMatchObject({
      behindTranscript: false,
      text: `${notesAfterReply(2)}\n- Новый ответ.`,
    });
  });

  it('gives a branch the notes written within its messages: none, the right earlier version, or the current ones', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    await saveNotes(chatId, notesAfterReply(3), 'Закреплено.');

    const fromFirst = await branch(chatId, 1);
    const fromThird = await branch(chatId, 3);
    const fromMiddle = await branch(chatId, 4);
    const fromEnd = await branch(chatId, 6);

    expect(fromFirst.worldNotes).toMatchObject({ enabled: true, pinned: 'Закреплено.', text: '' });
    expect(fromThird.worldNotes).toMatchObject({ coveredMessageCount: 2, text: notesAfterReply(1) });
    expect(fromMiddle.worldNotes).toMatchObject({ coveredMessageCount: 4, text: notesAfterReply(2) });
    expect(fromEnd.worldNotes).toMatchObject({ coveredMessageCount: 6, text: notesAfterReply(3) });
    expect((await deleteMessage(fromEnd.chat.id, 4, 'from-here')).worldNotes.text).toBe(notesAfterReply(1));
    expect((await readSession(chatId)).worldNotes.text).toBe(notesAfterReply(3));
  });

  it('discards a user edit of the notes once the transcript is cut before it', async () => {
    const chatId = await chatWithNotesAfterReplies(2);
    await saveNotes(chatId, 'Правка игрока: маяк на острове.', '');

    expect((await deleteMessage(chatId, 3)).worldNotes).toMatchObject({ text: 'Правка игрока: маяк на острове.' });
    expect((await deleteMessage(chatId, 3)).worldNotes).toMatchObject({ text: notesAfterReply(1), updatedBy: 'model' });
  });

  it('never stores model notes read from replies deleted during the update, and runs it again at once', async () => {
    const chatId = await chatWithNotesAfterReplies(1);
    const held = holdAnswer(answers());
    await sendMessage(chatId, 'Я поднимаюсь по лестнице.');
    await held.started;

    const afterDelete = await deleteMessage(chatId, 4);
    held.release('ADD Нити\n- Заметки из удалённого ответа');
    await waitForUpdate(chatId);

    expect(afterDelete.worldNotes.text).toBe(notesAfterReply(1));
    expect(notesRequests()).toHaveLength(3);
    expect((await readSession(chatId)).worldNotes).toMatchObject({ coveredMessageCount: 3, text: notesAfterReply(1) });
  });

  it('keeps the history through an export and an import', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    const exported = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}/export` });
    const imported = await api().app.inject({
      method: 'POST',
      url: '/api/chats/import',
      payload: { contentBase64: Buffer.from(exported.body, 'utf8').toString('base64') },
    });
    const importedId = ImportChatResponseSchema.parse(imported.json()).chat.id;

    expect((await readSession(importedId)).worldNotes.text).toBe(notesAfterReply(3));
    expect((await deleteMessage(importedId, 4, 'from-here')).worldNotes.text).toBe(notesAfterReply(1));
  });

  it('reads a chat stored before the history with its one earlier version, and rolls back to it', async () => {
    const chatId = await chatWithNotesAfterReplies(2);
    await rewriteStoredNotes(chatId, ({ anchor: _anchor, history, ...legacy }) => {
      const [earlier] = StoredHistorySchema.parse({ history }).history.snapshots;
      return { ...legacy, previous: { coverage: earlier?.coverage, text: notesAfterReply(1) } };
    });

    expect((await readSession(chatId)).worldNotes).toMatchObject({ behindTranscript: false, text: notesAfterReply(2) });
    expect((await deleteMessage(chatId, 4)).worldNotes).toMatchObject({ text: notesAfterReply(1) });
  });

  it('skips a damaged history entry with a warning and rolls back past it', async () => {
    const chatId = await chatWithNotesAfterReplies(3);
    await rewriteStoredNotes(chatId, (notes) => {
      const { history } = StoredHistorySchema.parse(notes);
      const [first, , ...rest] = history.snapshots;
      return { ...notes, history: { ...history, snapshots: [first, { anchor: 'сломано' }, ...rest] } };
    });

    const cut = await deleteMessage(chatId, 5, 'from-here');

    expect(cut.worldNotes).toMatchObject({ text: notesAfterReply(1) });
    expect(
      api().logs.lines.filter((line) => line.level === 'warn' && line.chatId === chatId && 'skippedSnapshots' in line),
    ).toHaveLength(1);
  });
});
