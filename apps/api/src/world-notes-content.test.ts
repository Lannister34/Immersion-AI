import {
  type ChatSessionDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
} from '@immersion/contracts/chats';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createManualTimers } from './test-support/manual-timers.js';
import { ProviderChatRequestFixtureSchema } from './test-support/provider-chat-request-fixture-schema.js';
import type { RecordedHttpRequest } from './test-support/recorded-http-request.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { useTestApi } from './test-support/use-test-api.js';
import { waitForWorldNotesUpdate } from './test-support/world-notes-updates.js';

const PROVIDER_URL = 'http://127.0.0.1:6007';
const COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const BUILT_IN_ID = 'builtin-game-master-by-image';
const NOTES_REQUEST_MARK = 'You are the note keeper of this roleplay now';
const DROPPED_MARK = "Messages that have dropped out of the narrator's view, oldest first:";
const MULTI_TURN_TIMEOUT_MS = 30_000;
const UNEVEN_REPLY_LENGTHS = [1, 0.4, 1.4, 0.4, 1.3, 0.4, 1.4, 1, 0.4];
const PADDING = 'Ветер гонит туман вдоль скал, и волны бьют в подножие маяка. '.repeat(12);

const OPENING_SCENE = [
  'Комната смотрителя занимает весь верхний ярус маяка. Вдоль круглых стен тянутся полки с картами,',
  'медными навигационными приборами и банками с солью; у окна стоит тяжёлый дубовый стол, заваленный',
  'вахтенными журналами, а над ним качается масляная лампа с треснувшим стеклом. В очаге тлеют угли,',
  'пахнет дёгтем и сырой шерстью, на крючках сушатся плащи. За столом сидят Ирина, Олег и Марта.',
].join(' ');

type NotesAnswer = (request: RecordedHttpRequest) => string;

interface ProviderMessage {
  readonly content: string;
  readonly role: string;
}

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

function messagesOf(request: RecordedHttpRequest): ProviderMessage[] {
  return request.json(ProviderChatRequestFixtureSchema).messages.map((message) => ({
    content: typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
    role: message.role,
  }));
}

function isNotesRequest(request: RecordedHttpRequest): boolean {
  return messagesOf(request).at(-1)?.content.includes(NOTES_REQUEST_MARK) ?? false;
}

function droppedBlockOf(request: RecordedHttpRequest): string | null {
  const instruction = messagesOf(request).at(-1)?.content ?? '';
  const start = instruction.indexOf(DROPPED_MARK);
  return start === -1 ? null : instruction.slice(start + DROPPED_MARK.length);
}

function markersIn(text: string): string[] {
  return [...text.matchAll(/\[(?:ход|ответ) \d+\]/gu)].map((match) => match[0]);
}

function markerOrder(marker: string): number {
  const [, kind, turn] = /\[(ход|ответ) (\d+)\]/u.exec(marker) ?? [];
  return Number(turn) * 2 + (kind === 'ответ' ? 1 : 0);
}

function byMarkerOrder(left: string, right: string): number {
  return markerOrder(left) - markerOrder(right);
}

function chronicleAnswer(request: RecordedHttpRequest): string {
  const block = droppedBlockOf(request);
  return block === null ? 'NO_CHANGES' : `ADD Хроника\n- Пересказ: ${markersIn(block).join(', ')}.`;
}

function useNotesContentApi() {
  const api = useTestApi({
    overrides: {
      worldNotesTimers: createManualTimers(),
      worldNotesUpdateTiming: { resumeDelayMs: 0, silenceTimeoutMs: 60_000 },
    },
  });
  let notesAnswers: NotesAnswer[] = [];
  let fallbackAnswer: NotesAnswer = () => 'NO_CHANGES';
  let storyAnswers: string[] = [];
  let storyReplies = 0;

  beforeEach(async () => {
    notesAnswers = [];
    fallbackAnswer = () => 'NO_CHANGES';
    storyAnswers = [];
    storyReplies = 0;
    await api().settings.write({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'story-model', url: PROVIDER_URL } },
      userName: 'Вера',
    });
    api().http.on('POST', COMPLETIONS_URL, (request) => {
      if (isNotesRequest(request)) {
        return completion((notesAnswers.shift() ?? fallbackAnswer)(request));
      }
      storyReplies += 1;
      return completion(storyAnswers.shift() ?? `[ответ ${storyReplies}] ${PADDING}`);
    });
  });

  async function createChat(): Promise<string> {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { systemPromptId: BUILT_IN_ID },
    });
    expect(response.statusCode).toBe(201);
    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function readSession(chatId: string): Promise<ChatSessionDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    return GetChatSessionResponseSchema.parse(response.json());
  }

  async function sendAndUpdate(chatId: string, message: string) {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message },
    });
    expect(response.statusCode).toBe(200);
    return waitForWorldNotesUpdate(api().modules.generation.worldNotesUpdates, chatId);
  }

  async function cutFrom(chatId: string, index: number): Promise<ChatSessionDto> {
    const response = await api().app.inject({
      method: 'DELETE',
      url: `/api/chats/${chatId}/messages/${index}?mode=from-here`,
    });
    expect(response.statusCode).toBe(200);
    return z.object({ session: GetChatSessionResponseSchema }).parse(response.json()).session;
  }

  async function useSmallContext(trim: 'trim_middle' | 'trim_start'): Promise<void> {
    await api().settings.patch({
      activePresetId: 'small',
      modelPresetMap: {},
      samplerPresets: [
        storedSamplerPreset('small', 'Small', {
          context_trim_strategy: trim,
          max_context_length: 2600,
          max_length: 300,
        }),
      ],
    });
  }

  return {
    api,
    createChat,
    cutFrom,
    notesAnswers: () => notesAnswers,
    notesRequests: () => api().http.requests.filter(isNotesRequest),
    readSession,
    sendAndUpdate,
    setFallbackAnswer: (answer: NotesAnswer) => {
      fallbackAnswer = answer;
    },
    storyAnswers: () => storyAnswers,
    useSmallContext,
  };
}

describe('world notes content', () => {
  const chat = useNotesContentApi();

  it('asks the note keeper for character sheets and hidden state, never a recap of the scene it can see', async () => {
    const chatId = await chat.createChat();
    chat.storyAnswers().push(OPENING_SCENE);
    chat
      .notesAnswers()
      .push(() =>
        [
          'SET Персонажи / Ирина',
          '- Внешность: худая, коротко стриженная.',
          '- Характер: резкая; говорит отрывисто.',
          '- Прошлое: дочь прежнего смотрителя.',
          '- Отношение к Вере: не доверяет.',
          'ADD Скрытое',
          '- Олег знает, кто погасил маяк в прошлую бурю.',
        ].join('\n'),
      );

    const status = await chat.sendAndUpdate(chatId, 'Я вхожу в комнату смотрителя.');

    expect(status).toMatchObject({ error: null, state: 'idle' });
    const [request] = chat.notesRequests();
    if (request === undefined) throw new Error('Expected a notes request.');
    const messages = messagesOf(request);
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[2]?.content).toBe(OPENING_SCENE);
    const instruction = messages[3]?.content ?? '';
    expect(instruction).toContain('the world notes must hold only what those do not say');
    expect(instruction).toContain('no descriptions of the scene, the room or the weather');
    expect(instruction).toContain(
      'one "### <name>" subsection for every named character, Вера (the protagonist) included',
    );
    expect(instruction).toContain('decide them once, consistent with the text, and keep them afterwards');
    expect(instruction).toContain('The narrator still sees every message, so leave this section alone.');
    expect(droppedBlockOf(request)).toBeNull();
    expect((await chat.readSession(chatId)).worldNotes).toMatchObject({
      chronicle: { from: 0, to: 0 },
      text: [
        '## Персонажи',
        '### Ирина',
        '- Внешность: худая, коротко стриженная.',
        '- Характер: резкая; говорит отрывисто.',
        '- Прошлое: дочь прежнего смотрителя.',
        '- Отношение к Вере: не доверяет.',
        '',
        '## Скрытое',
        '- Олег знает, кто погасил маяк в прошлую бурю.',
      ].join('\n'),
    });
  });

  it('refuses a chronicle while the whole story is in view, keeping the old notes', async () => {
    const chatId = await chat.createChat();
    chat.notesAnswers().push(() => 'ADD Хроника\n- Вера вошла в комнату смотрителя.');

    const status = await chat.sendAndUpdate(chatId, 'Я вхожу в комнату смотрителя.');

    expect(status).toMatchObject({ state: 'failed' });
    expect(status.error).toContain('Модель ответила не правками заметок');
    expect((await chat.readSession(chatId)).worldNotes).toMatchObject({ behindTranscript: true, text: '' });
  });

  it.each([
    { replyLengths: [1], trim: 'trim_start' as const },
    { replyLengths: [1], trim: 'trim_middle' as const },
    { replyLengths: UNEVEN_REPLY_LENGTHS, trim: 'trim_middle' as const },
  ])(
    'chronicles each message once as it drops out of view ($trim, replies $replyLengths)',
    async ({ replyLengths, trim }) => {
      await chat.useSmallContext(trim);
      chat.setFallbackAnswer(chronicleAnswer);
      const chatId = await chat.createChat();
      const ranges: { from: number; to: number }[] = [];

      for (let turn = 1; turn <= 9; turn += 1) {
        const length = replyLengths[(turn - 1) % replyLengths.length] ?? 1;
        chat.storyAnswers().push(`[ответ ${turn}] ${PADDING.repeat(2).slice(0, Math.round(PADDING.length * length))}`);
        const status = await chat.sendAndUpdate(chatId, `[ход ${turn}] ${PADDING}`);
        expect(status).toMatchObject({ error: null, state: 'idle' });
        ranges.push((await chat.readSession(chatId)).worldNotes.chronicle ?? { from: 0, to: 0 });
      }

      const session = await chat.readSession(chatId);
      const blocks = chat.notesRequests().flatMap((request) => {
        const block = droppedBlockOf(request);
        return block === null ? [] : [{ block, request }];
      });
      const chronicled = blocks.flatMap(({ block }) => markersIn(block));
      const range = ranges.at(-1)!;
      const first = range.from;
      const expected = session.messages.slice(range.from, range.to).flatMap((message) => markersIn(message.content));

      expect(blocks.length).toBeGreaterThan(1);
      expect([...chronicled].sort(byMarkerOrder)).toEqual(expected);
      expect(new Set(chronicled).size).toBe(chronicled.length);
      if (replyLengths.length > 1) {
        expect(ranges.some((current, index) => index > 0 && current.from < ranges[index - 1]!.from)).toBe(true);
      }
      for (const { block, request } of blocks) {
        const transcript = messagesOf(request)
          .slice(1, -1)
          .map((message) => message.content)
          .join('\n');
        for (const marker of markersIn(block)) expect(transcript).not.toContain(marker);
      }
      if (trim === 'trim_start') {
        expect(first).toBe(0);
      } else {
        expect(first).toBeGreaterThan(0);
        const head = session.messages.slice(0, first).flatMap((message) => markersIn(message.content));
        const lastStoryRequest = chat
          .api()
          .http.requests.filter((request) => !isNotesRequest(request))
          .at(-1)!;
        const storyTranscript = messagesOf(lastStoryRequest)
          .map((message) => message.content)
          .join('\n');
        expect(head.filter((marker) => storyTranscript.includes(marker))).toEqual(head);
      }
      expect(session.worldNotes.text).toContain('## Хроника\n- Пересказ:');
    },
    MULTI_TURN_TIMEOUT_MS,
  );

  it(
    'keeps the chronicle where it was when the model skips the dropped messages, and sends them again',
    async () => {
      await chat.useSmallContext('trim_start');
      let skipped: string | null = null;
      chat.setFallbackAnswer((request) => {
        const block = droppedBlockOf(request);
        if (block === null) return 'NO_CHANGES';
        if (skipped === null) {
          skipped = block;
          return 'NO_CHANGES';
        }
        return chronicleAnswer(request);
      });
      const chatId = await chat.createChat();

      let turn = 0;
      while (skipped === null && turn < 12) {
        turn += 1;
        await chat.sendAndUpdate(chatId, `[ход ${turn}] ${PADDING}`);
      }
      const rangeAfterSkip = (await chat.readSession(chatId)).worldNotes.chronicle;
      await chat.sendAndUpdate(chatId, `[ход ${turn + 1}] ${PADDING}`);

      expect(skipped).not.toBeNull();
      expect(rangeAfterSkip).toEqual({ from: 0, to: 0 });
      const lastBlock = droppedBlockOf(chat.notesRequests().at(-1)!);
      expect(markersIn(lastBlock ?? '')[0]).toBe(markersIn(skipped ?? '')[0]);
      expect((await chat.readSession(chatId)).worldNotes.chronicle?.to).toBeGreaterThan(0);
    },
    MULTI_TURN_TIMEOUT_MS,
  );

  it('shortens the longest sections in one more request when an update would pass the cap', async () => {
    const chatId = await chat.createChat();
    const threads = Array.from({ length: 58 }, (_, index) => `- Нить ${index}: ${'ж'.repeat(90)}`).join('\n');
    const save = await chat.api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/world-notes`,
      payload: { expectedRevision: 0, pinned: '', text: `## Персонажи\n### Ирина\n- Резкая.\n\n## Нити\n${threads}` },
    });
    expect(save.statusCode).toBe(200);
    chat.notesAnswers().push(
      () => `ADD Нити\n- Новая нить: ${'щ'.repeat(200)}`,
      () => 'SET Нити\n- Кто погасил маяк?\nADD Персонажи / Олег\n- Хромает.',
    );

    const status = await chat.sendAndUpdate(chatId, 'Я вхожу в комнату смотрителя.');

    expect(status).toMatchObject({ error: null, state: 'idle' });
    const compression = messagesOf(chat.notesRequests()[1]!);
    expect(compression).toHaveLength(1);
    expect(compression[0]?.content).toContain('## Нити (at most 800 characters, now');
    expect(compression[0]?.content).not.toContain('## Персонажи (at most');
    expect((await chat.readSession(chatId)).worldNotes.text).toBe(
      '## Персонажи\n### Ирина\n- Резкая.\n\n## Нити\n- Кто погасил маяк?',
    );
  });

  it(
    'rolls the chronicle back with the notes when the transcript is cut below it',
    async () => {
      await chat.useSmallContext('trim_start');
      chat.setFallbackAnswer(chronicleAnswer);
      const chatId = await chat.createChat();
      for (let turn = 1; turn <= 8; turn += 1) {
        await chat.sendAndUpdate(chatId, `[ход ${turn}] ${PADDING}`);
      }
      const before = (await chat.readSession(chatId)).worldNotes;
      expect(before.chronicle?.to).toBeGreaterThan(2);

      const cut = await chat.cutFrom(chatId, 3);

      expect(cut.messages).toHaveLength(2);
      expect(cut.worldNotes.chronicle).toEqual({ from: 0, to: 0 });
      expect(cut.worldNotes.text).not.toContain('## Хроника');
    },
    MULTI_TURN_TIMEOUT_MS,
  );

  it(
    'starts the chronicle over when the player clears the notes',
    async () => {
      await chat.useSmallContext('trim_start');
      chat.setFallbackAnswer(chronicleAnswer);
      const chatId = await chat.createChat();
      for (let turn = 1; turn <= 6; turn += 1) {
        await chat.sendAndUpdate(chatId, `[ход ${turn}] ${PADDING}`);
      }
      const before = (await chat.readSession(chatId)).worldNotes;
      expect(before.chronicle?.to).toBeGreaterThan(0);

      const cleared = await chat.api().app.inject({
        method: 'PUT',
        url: `/api/chats/${chatId}/world-notes`,
        payload: { expectedRevision: before.revision, pinned: '', text: '' },
      });

      expect(cleared.statusCode).toBe(200);
      expect((await chat.readSession(chatId)).worldNotes).toMatchObject({ chronicle: { from: 0, to: 0 }, text: '' });
    },
    MULTI_TURN_TIMEOUT_MS,
  );
});
