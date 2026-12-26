import { CreateChatResponseSchema } from '@immersion/contracts/chats';
import { beforeEach, describe, expect, it } from 'vitest';

import { openAiChatCompletion, providerFailure } from './provider-responses.js';
import { runChatReplyJob, runChatReplyRegenerationJob } from './run-chat-reply-job.js';
import { useTestApi } from './use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;

describe('runChatReplyJob', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
  });

  async function createChat(): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Маяк' } });

    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function readContents(chatId: string): Promise<string[] | undefined> {
    return (await api().modules.chats.getChatSession(chatId))?.messages.map(({ content }) => content);
  }

  it('resolves once the reply is stored, and so does a regeneration of it', async () => {
    api().http.once('POST', COMPLETIONS_URL, () => openAiChatCompletion('Маяк погас.'));
    api().http.once('POST', COMPLETIONS_URL, () => openAiChatCompletion('Маяк горит.'));
    const chatId = await createChat();

    const reply = await runChatReplyJob(api(), { chatId, message: 'Что с маяком?' });
    const afterReply = await readContents(chatId);
    const regeneration = await runChatReplyRegenerationJob(api(), chatId);

    expect(reply).toMatchObject({ chatId, error: null, status: 'completed' });
    expect(afterReply).toEqual(['Что с маяком?', 'Маяк погас.']);
    expect(regeneration).toMatchObject({ chatId, error: null, status: 'completed' });
    expect(await readContents(chatId)).toEqual(['Что с маяком?', 'Маяк горит.']);
  });

  it('resolves with the failure the test expects and rejects with one it does not', async () => {
    api().http.on('POST', COMPLETIONS_URL, () => providerFailure());
    const chatId = await createChat();

    const failed = await runChatReplyJob(api(), { chatId, message: 'Что с маяком?' }, 'failed');

    expect(failed.error).toMatchObject({ code: 'provider_generation_failed' });
    await expect(runChatReplyJob(api(), { chatId, mode: 'answer' })).rejects.toThrow(
      'settled as failed, not completed',
    );
  });

  it('rejects with the answer of an api that starts no job', async () => {
    await expect(runChatReplyJob(api(), { chatId: 'missing-chat', message: 'Есть кто?' })).rejects.toThrow(
      /^The api started no reply job: 404 .*"code":"chat_not_found"/,
    );
  });
});
