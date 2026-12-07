import fs from 'node:fs/promises';
import path from 'node:path';

import {
  BranchChatResponseSchema,
  type ChatSessionDto,
  ChatWorldNotesResponseSchema,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  ImportChatResponseSchema,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import {
  ChatReplyPromptPreviewResponseSchema,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';
import { ApiProblemSchema } from '@immersion/contracts/problems';
import { LibraryPromptDetailResponseSchema } from '@immersion/contracts/prompt-library';
import { beforeEach, describe, expect, it } from 'vitest';

import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const BUILT_IN_ID = 'builtin-game-master-by-image';
const NOTES_TEXT = 'Ингрид — смотритель маяка, повязка на левом глазу. 🌫️';
const PINNED_TEXT = 'Вера — археолог, боится высоты.';

describe('chat world notes', () => {
  const api = useTestApi();

  beforeEach(async () => {
    await api().settings.write({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'vision-model', url: PROVIDER_URL } },
      userName: 'Вера',
    });
    api().http.on('POST', `${PROVIDER_URL}/v1/chat/completions`, () =>
      Response.json({ choices: [{ message: { content: 'Туман над гаванью.' } }] }),
    );
  });

  async function createChat(payload: Record<string, unknown> = {}): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload });
    expect(response.statusCode).toBe(201);
    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function readSession(chatId: string): Promise<ChatSessionDto> {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    expect(response.statusCode).toBe(200);
    return GetChatSessionResponseSchema.parse(response.json());
  }

  function saveNotes(chatId: string, payload: Record<string, unknown>) {
    return api().app.inject({ method: 'PUT', url: `/api/chats/${chatId}/world-notes`, payload });
  }

  function setEnabled(chatId: string, enabled: boolean) {
    return api().app.inject({ method: 'PUT', url: `/api/chats/${chatId}/world-notes/enabled`, payload: { enabled } });
  }

  async function writeNotes(chatId: string): Promise<ChatSessionDto> {
    await setEnabled(chatId, true);
    const response = await saveNotes(chatId, { expectedRevision: 0, pinned: PINNED_TEXT, text: NOTES_TEXT });
    expect(response.statusCode).toBe(200);
    return ChatWorldNotesResponseSchema.parse(response.json());
  }

  function chatFilePath(chatId: string): string {
    return path.join(api().dataRoot, 'chats', '_no_character_', `${chatId}.jsonl`);
  }

  it('starts a chat with notes off and empty', async () => {
    const chatId = await createChat();

    expect((await readSession(chatId)).worldNotes).toEqual({
      behindTranscript: false,
      chronicle: { from: 0, to: 0 },
      coveredMessageCount: null,
      enabled: false,
      pinned: '',
      revision: 0,
      text: '',
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('turns notes on for a chat started from the built-in game master, whose library entry keeps them', async () => {
    const builtIn = LibraryPromptDetailResponseSchema.parse(
      (await api().app.inject({ method: 'GET', url: `/api/prompt-library/${BUILT_IN_ID}` })).json(),
    ).prompt;
    const chatId = await createChat({ systemPromptId: BUILT_IN_ID });

    expect(builtIn.keepWorldNotes).toBe(true);
    expect((await readSession(chatId)).worldNotes.enabled).toBe(true);
  });

  it('saves notes the user writes, outside ASCII, and keeps them after a reload', async () => {
    const chatId = await createChat();

    const saved = await writeNotes(chatId);

    expect(saved.worldNotes).toMatchObject({
      enabled: true,
      pinned: PINNED_TEXT,
      revision: 1,
      text: NOTES_TEXT,
      updatedBy: 'user',
    });
    expect((await readSession(chatId)).worldNotes).toEqual(saved.worldNotes);
  });

  it('refuses a save computed from an older revision and keeps what is stored', async () => {
    const chatId = await createChat();
    await writeNotes(chatId);
    const before = await fs.readFile(chatFilePath(chatId), 'utf8');

    const response = await saveNotes(chatId, { expectedRevision: 0, pinned: '', text: 'Чужая правка' });

    expect(response.statusCode).toBe(409);
    expect(ApiProblemSchema.parse(response.json()).code).toBe('world_notes_conflict');
    expect(await fs.readFile(chatFilePath(chatId), 'utf8')).toBe(before);
  });

  it('repeats a save that already landed without a conflict', async () => {
    const chatId = await createChat();
    await writeNotes(chatId);

    const repeated = await saveNotes(chatId, { expectedRevision: 0, pinned: PINNED_TEXT, text: NOTES_TEXT });

    expect(repeated.statusCode).toBe(200);
    expect(ChatWorldNotesResponseSchema.parse(repeated.json()).worldNotes.revision).toBe(1);
  });

  it('refuses every notes write over a stored block it cannot read, and keeps that block', async () => {
    const chatId = await createChat();
    const [headerLine = '{}', ...rest] = (await fs.readFile(chatFilePath(chatId), 'utf8')).split('\n');
    const unreadable = { enabled: true, revision: 4, text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH + 1) };
    await fs.writeFile(
      chatFilePath(chatId),
      [JSON.stringify({ ...JSON.parse(headerLine), world_notes: unreadable }), ...rest].join('\n'),
    );
    const before = await fs.readFile(chatFilePath(chatId), 'utf8');

    expect((await readSession(chatId)).worldNotes).toMatchObject({ enabled: false, revision: 0, text: '' });
    const toggle = await setEnabled(chatId, true);
    const save = await saveNotes(chatId, { expectedRevision: 0, pinned: '', text: 'Новые заметки' });

    for (const response of [toggle, save]) {
      expect(response.statusCode).toBe(500);
      expect(ApiProblemSchema.parse(response.json()).code).toBe('world_notes_unreadable');
    }
    expect(await fs.readFile(chatFilePath(chatId), 'utf8')).toBe(before);
  });

  it('accepts notes at their caps and refuses one character more', async () => {
    const chatId = await createChat();
    const atCap = { pinned: 'П'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH), text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH) };

    const tooLongText = await saveNotes(chatId, { ...atCap, expectedRevision: 0, text: `${atCap.text}Ж` });
    const tooLongPinned = await saveNotes(chatId, { ...atCap, expectedRevision: 0, pinned: `${atCap.pinned}П` });
    const fits = await saveNotes(chatId, { ...atCap, expectedRevision: 0 });

    expect([tooLongText.statusCode, tooLongPinned.statusCode, fits.statusCode]).toEqual([400, 400, 200]);
    expect((await readSession(chatId)).worldNotes).toMatchObject({ ...atCap, revision: 1 });
  });

  it('switches notes off and on without touching their text or revision', async () => {
    const chatId = await createChat();
    await writeNotes(chatId);

    const off = ChatWorldNotesResponseSchema.parse((await setEnabled(chatId, false)).json());
    const offAgain = ChatWorldNotesResponseSchema.parse((await setEnabled(chatId, false)).json());

    expect(off.worldNotes).toMatchObject({ enabled: false, revision: 1, text: NOTES_TEXT });
    expect(offAgain.worldNotes).toEqual(off.worldNotes);
  });

  it('answers 404 for notes of a chat that does not exist', async () => {
    const response = await saveNotes('missing-chat', { expectedRevision: 0, pinned: '', text: 'x' });

    expect(response.statusCode).toBe(404);
  });

  it('sends enabled notes right after the system prompt and leaves them out of the editable prompt text', async () => {
    const chatId = await createChat({ systemPromptId: BUILT_IN_ID });
    await writeNotes(chatId);

    const reply = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Я стучу в дверь маяка.' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(
      (
        await api().app.inject({ method: 'POST', url: '/api/generation/chat-reply-preview', payload: { chatId } })
      ).json(),
    );

    expect(reply.statusCode).toBe(200);
    const system = readProviderChatRequest(api().http).messages[0];
    expect(system?.role).toBe('system');
    expect(system?.content).toContain(`Pinned by the user:\n${PINNED_TEXT}\n\nNotes:\n${NOTES_TEXT}`);
    expect(preview.diagnostics.systemPromptText).not.toContain('World notes');
    expect(preview.diagnostics.tokenEstimate.worldNotes).toBeGreaterThan(0);
  });

  it('builds a regenerate prompt without the notes written after the reply it replaces', async () => {
    const chatId = await createChat();
    const first = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Я стучу в дверь маяка.' },
    });
    await writeNotes(chatId);

    const regenerate = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId },
    });
    const started = StartChatReplyGenerationJobResponseSchema.parse(regenerate.json());
    await waitForGenerationJob(api(), started.job.id, 'completed');

    expect(first.statusCode).toBe(200);
    expect(regenerate.statusCode).toBe(202);
    expect(started.session.worldNotes).toMatchObject({ pinned: PINNED_TEXT, text: '' });
    const system = readProviderChatRequest(api().http, 1).messages[0];
    expect(system?.content).toContain(PINNED_TEXT);
    expect(system?.content).not.toContain(NOTES_TEXT);
  });

  it('copies the notes into a branch and through an export and import', async () => {
    const chatId = await createChat();
    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Начнём.' },
    });
    const saved = await writeNotes(chatId);

    const branch = BranchChatResponseSchema.parse(
      (
        await api().app.inject({
          method: 'POST',
          url: `/api/chats/${chatId}/branch`,
          payload: { throughMessageIndex: 2 },
        })
      ).json(),
    );
    const exported = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}/export` });
    const imported = ImportChatResponseSchema.parse(
      (
        await api().app.inject({
          method: 'POST',
          url: '/api/chats/import',
          payload: { contentBase64: Buffer.from(exported.body, 'utf8').toString('base64') },
        })
      ).json(),
    );

    expect((await readSession(branch.chat.id)).worldNotes).toEqual(saved.worldNotes);
    expect((await readSession(imported.chat.id)).worldNotes).toMatchObject({
      enabled: true,
      pinned: PINNED_TEXT,
      text: NOTES_TEXT,
    });
  });
});
