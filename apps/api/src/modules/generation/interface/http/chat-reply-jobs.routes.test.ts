import { CreateChatResponseSchema, GetChatSessionResponseSchema } from '@immersion/contracts/chats';
import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { waitForGenerationJob } from '../../../../test-support/generation-jobs.js';
import { openAiChatStream } from '../../../../test-support/provider-responses.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6015';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;

describe('chat reply jobs route', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
  });

  async function createChat(): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Обрыв' } });

    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function readMessages(chatId: string) {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });

    return GetChatSessionResponseSchema.parse(response.json()).messages.map(({ content, role }) => ({ content, role }));
  }

  it('a truncated stream fails the job and appends no assistant message', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Начало ' }, { content: 'ответа' }], { terminal: 'none' }),
    );
    const chatId = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId, message: 'Расскажи историю.' },
    });
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    const failed = await waitForGenerationJob(api(), job.id, 'failed');

    expect(response.statusCode).toBe(202);
    expect(failed.error).toMatchObject({
      code: 'provider_generation_failed',
      message: 'Модель прервала ответ до его завершения. Попробуйте ещё раз.',
    });
    expect(await readMessages(chatId)).toEqual([{ content: 'Расскажи историю.', role: 'user' }]);
  });

  it('a stream that ends with finish_reason and no [DONE] completes the job', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Целый ' }, { content: 'ответ.' }], { terminal: 'finish-reason' }),
    );
    const chatId = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId, message: 'Расскажи историю.' },
    });
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    await waitForGenerationJob(api(), job.id, 'completed');

    expect(await readMessages(chatId)).toEqual([
      { content: 'Расскажи историю.', role: 'user' },
      { content: 'Целый ответ.', role: 'assistant' },
    ]);
  });
});
