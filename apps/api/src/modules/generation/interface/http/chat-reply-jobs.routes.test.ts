import { CreateChatResponseSchema, GetChatSessionResponseSchema } from '@immersion/contracts/chats';
import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import { waitForGenerationJob } from '../../../../test-support/generation-jobs.js';
import { openAiChatCompletion, openAiChatStream } from '../../../../test-support/provider-responses.js';
import { runChatReplyJob } from '../../../../test-support/run-chat-reply-job.js';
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

  it.each([
    { code: 'nothing_to_answer', mode: 'answer', payload: { mode: 'answer' }, url: '/api/generation/chat-reply-jobs' },
    {
      code: 'nothing_to_continue',
      mode: 'continue',
      payload: { mode: 'continue' },
      url: '/api/generation/chat-reply-jobs',
    },
    {
      code: 'no_assistant_message_to_regenerate',
      mode: 'regenerate',
      payload: {},
      url: '/api/generation/chat-reply-jobs/regenerate',
    },
  ])('$mode on an empty chat answers 409 $code and reserves no job', async ({ code, payload, url }) => {
    const chatId = await createChat();

    const response = await api().app.inject({ method: 'POST', url, payload: { ...payload, chatId } });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code });
    expect(api().dependencies.generationJobs.list({ chatId })).toEqual([]);
  });

  it('a request repeated after its job ended adds a second user message and a second reply', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Маяк погас.'));
    const chatId = await createChat();
    const command = { chatId, message: 'Что с маяком?' };

    const first = await runChatReplyJob(api(), command);
    const second = await runChatReplyJob(api(), command);

    expect(second.id).not.toBe(first.id);
    expect(await readMessages(chatId)).toEqual([
      { content: 'Что с маяком?', role: 'user' },
      { content: 'Маяк погас.', role: 'assistant' },
      { content: 'Что с маяком?', role: 'user' },
      { content: 'Маяк погас.', role: 'assistant' },
    ]);
  });

  it('POST /api/generation/chat-reply answers 404 route_not_found and stores nothing', async () => {
    const chatId = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId, message: 'Есть кто на маяке?' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'route_not_found' });
    expect(await readMessages(chatId)).toEqual([]);
  });
});
