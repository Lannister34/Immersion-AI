import path from 'node:path';

import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { CLIENT_DISCONNECT_LOG_MESSAGE, clientDisconnectOutcome } from './test-support/client-disconnect-outcome.js';
import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { seedRunningLlamaServer } from './test-support/llama-server-seeding.js';
import { openSocketRequest } from './test-support/open-socket-request.js';
import { openAiChatCompletion } from './test-support/provider-responses.js';
import { storedSamplerPreset } from './test-support/stored-sampler-preset.js';
import { useTestApi } from './test-support/use-test-api.js';

const SERVER_PORT = 6013;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;
const TOKENIZE_URL = `${SERVER_URL}/tokenize`;
const NOTES_PROMPT_ID = 'builtin-game-master-by-image';

describe('a cancelled request stops counting tokens on the built-in server', () => {
  const api = useTestApi({ fixture: 'smoke', llamaServerBinary: true });

  beforeEach(async () => {
    await api().settings.patch({ backendMode: 'builtin' });
    await seedRunningLlamaServer(api(), {
      modelPath: path.join(api().dataRoot, 'models', 'sandbox.gguf'),
      port: SERVER_PORT,
    });
  });

  async function createChat(payload: Record<string, unknown> = { title: 'Подсчёт токенов' }): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload });

    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function createChatWithQuestion(): Promise<string> {
    const chatId = await createChat();
    await api().modules.chats.appendChatMessages(chatId, [
      { content: 'Кто здесь?', createdAt: '2026-01-01T00:00:00.000Z', role: 'user' },
    ]);

    return chatId;
  }

  async function expectDisconnectToAbortTheCount(url: string, payload: unknown): Promise<void> {
    const tokenize = api().http.hold('POST', TOKENIZE_URL);
    const client = openSocketRequest(`${await api().listen()}${url}`, payload);
    const outcome = clientDisconnectOutcome(api().logs);
    await tokenize.started;

    await client.disconnect();
    await tokenize.aborted;

    expect(await outcome).toMatchObject({ level: 'info', msg: CLIENT_DISCONNECT_LOG_MESSAGE });
  }

  it('when the browser drops a prompt preview', async () => {
    await expectDisconnectToAbortTheCount('/api/generation/chat-reply-preview', { chatId: await createChat() });
  });

  it('when the client drops a first message', async () => {
    await expectDisconnectToAbortTheCount('/api/generation/first-message', { chatId: await createChat() });
  });

  it('when the client drops a direct reply', async () => {
    await expectDisconnectToAbortTheCount('/api/generation/chat-reply', {
      chatId: await createChatWithQuestion(),
      mode: 'answer',
    });
  });

  it('but still refuses a new message that cannot fit, instead of storing it, when its client leaves during the check', async () => {
    await api().settings.patch({
      activePresetId: 'tight',
      modelPresetMap: {},
      samplerPresets: [storedSamplerPreset('tight', 'Тесный', { max_context_length: 4096, max_length: 4095 })],
    });
    const chatId = await createChat();
    const tokenize = api().http.hold('POST', TOKENIZE_URL);
    api().http.on('POST', TOKENIZE_URL, () => Response.json({ tokens: [1, 2] }));
    const client = openSocketRequest(`${await api().listen()}/api/generation/chat-reply`, {
      chatId,
      message: 'Кто здесь?',
    });
    const refusal = api().logs.firstLine(({ code }) => code === 'prompt_exceeds_context');
    await tokenize.started;

    await client.disconnect();
    tokenize.release(Response.json({ tokens: [] }));
    await refusal;

    expect((await api().modules.chats.getChatSession(chatId))?.messages).toEqual([]);
  });

  it('when an OpenAI-compatible client leaves while its usage is counted', async () => {
    api().http.on('POST', `${SERVER_URL}/v1/chat/completions`, () => openAiChatCompletion('Это я.'));

    await expectDisconnectToAbortTheCount('/v1/chat/completions', {
      messages: [{ content: 'Кто здесь?', role: 'user' }],
    });
  });

  it('when a reply job is cancelled, and the next preview counts exactly again', async () => {
    const chatId = await createChatWithQuestion();
    const tokenize = api().http.hold('POST', TOKENIZE_URL);
    const started = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId, mode: 'answer' },
    });
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(started.json());
    await tokenize.started;

    await api().app.inject({ method: 'POST', url: `/api/generation/jobs/${job.id}/cancel` });
    await tokenize.aborted;
    await waitForGenerationJob(api(), job.id, 'canceled');

    api().http.on('POST', TOKENIZE_URL, () => Response.json({ tokens: [1, 2] }));
    const preview = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId },
    });
    expect(preview.json()).toMatchObject({ diagnostics: { tokenCountMethod: 'exact' } });
  });

  it('when the app closes during a world notes update', async () => {
    const chatId = await createChat({ systemPromptId: NOTES_PROMPT_ID });
    const tokenize = api().http.hold('POST', TOKENIZE_URL);

    const refresh = await api().app.inject({ method: 'POST', url: `/api/generation/world-notes/${chatId}/refresh` });
    expect(refresh.statusCode).toBe(202);
    await tokenize.started;
    await api().app.close();

    await tokenize.aborted;
  });
});
