import { CreateChatResponseSchema, GetChatSessionResponseSchema } from '@immersion/contracts/chats';
import type { GenerationJobDto } from '@immersion/contracts/generation';
import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LogLine } from '../../../../test-support/capturing-logger.js';
import { waitForGenerationJob } from '../../../../test-support/generation-jobs.js';
import { eventStream, openAiChatCompletion, providerFailure } from '../../../../test-support/provider-responses.js';
import { runChatReplyJob } from '../../../../test-support/run-chat-reply-job.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6017';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const JOBS_URL = '/api/generation/chat-reply-jobs';
const API_KEY = 'sk-canary-job';
const SECRET = 'Тайна7314';
const IMAGE_DATA = 'data:image/png;base64,aVZCT1J3MEtHZ28';

describe('a failed chat reply job', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ apiKey: API_KEY, url: PROVIDER_URL });
  });

  async function createChat(): Promise<string> {
    const response = await api().app.inject({ method: 'POST', url: '/api/chats', payload: { title: 'Сбой' } });

    return CreateChatResponseSchema.parse(response.json()).chat.id;
  }

  async function startJob(payload: object): Promise<GenerationJobDto> {
    const response = await api().app.inject({ method: 'POST', payload, url: JOBS_URL });

    return StartChatReplyGenerationJobResponseSchema.parse(response.json()).job;
  }

  function troubleLines(): LogLine[] {
    return api().logs.lines.filter((line) => line.level === 'error' || line.level === 'warn');
  }

  it('carries the code and the message the same failure has over HTTP', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => providerFailure());

    const overHttp = await api().app.inject({
      method: 'POST',
      payload: { chatId: await createChat() },
      url: '/api/generation/first-message',
    });
    const failed = await runChatReplyJob(api(), { chatId: await createChat(), message: 'Где маяк?' }, 'failed');

    expect(overHttp.statusCode).toBe(502);
    expect(failed.error).toEqual(overHttp.json());
  });

  it('is logged once at error with its job and chat when the provider fails', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => providerFailure());
    const chatId = await createChat();

    const failed = await runChatReplyJob(api(), { chatId, message: 'Где маяк?' }, 'failed');

    expect(failed.error?.code).toBe('provider_generation_failed');
    expect(troubleLines()).toEqual([
      expect.objectContaining({
        chatId,
        code: 'provider_generation_failed',
        err: expect.objectContaining({ message: 'Provider returned HTTP 500' }),
        jobId: failed.id,
        level: 'error',
      }),
    ]);
  });

  it('says chat_not_found when its chat was deleted while the provider was answering', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chatId = await createChat();
    const job = await startJob({ chatId, message: 'Где маяк?' });
    await provider.started;

    const deleted = await api().app.inject({ method: 'DELETE', url: `/api/chats/${chatId}` });
    provider.release(openAiChatCompletion('За мысом.'));
    const failed = await waitForGenerationJob(api(), job.id, 'failed');

    expect(deleted.statusCode).toBeLessThan(300);
    expect(failed.error).toEqual({ code: 'chat_not_found', message: 'Чат не найден.' });
    expect(troubleLines()).toEqual([
      expect.objectContaining({ chatId, code: 'chat_not_found', jobId: job.id, level: 'warn' }),
    ]);
  });

  it('says a continuation was not saved when the reply it continues was edited meanwhile', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chatId = await createChat();
    await api().modules.chats.appendChatMessages(chatId, [
      { content: 'Где маяк?', createdAt: '2026-01-01T00:00:00.000Z', role: 'user' },
      { content: 'За мысом', createdAt: '2026-01-01T00:00:01.000Z', role: 'assistant' },
    ]);
    const job = await startJob({ chatId, mode: 'continue' });
    await provider.started;

    await api().app.inject({
      method: 'PATCH',
      payload: { content: 'У причала' },
      url: `/api/chats/${chatId}/messages/2`,
    });
    provider.release(openAiChatCompletion(' светит огонь.'));
    const failed = await waitForGenerationJob(api(), job.id, 'failed');

    expect(failed.error).toEqual({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — продолжение не было сохранено.',
    });
    const stored = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });
    expect(GetChatSessionResponseSchema.parse(stored.json()).messages.map(({ content }) => content)).toEqual([
      'Где маяк?',
      'У причала',
    ]);
  });

  it('points to the log in Russian for an unexpected fault, while the request keeps its 500, and is logged once', async () => {
    const chatId = await createChat();
    const write = vi
      .spyOn(api().dependencies.chatRepository, 'appendGenericChatMessages')
      .mockRejectedValue(new Error('ENOSPC: no space left on device'));

    const response = await api().app.inject({
      method: 'POST',
      payload: { chatId, message: 'Где маяк?' },
      url: JOBS_URL,
    });
    write.mockRestore();

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ code: 'internal_error', message: 'Unexpected error.' });
    expect(api().dependencies.generationJobs.list({ chatId })).toEqual([
      expect.objectContaining({
        error: { code: 'generation_failed', message: 'Генерация не удалась — подробности в логе API.' },
        status: 'failed',
      }),
    ]);
    expect(troubleLines()).toEqual([
      expect.objectContaining({
        err: expect.objectContaining({ message: 'ENOSPC: no space left on device' }),
        level: 'error',
      }),
    ]);
  });

  it('is not a failure when the reader cancels it: nothing is logged', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const job = await startJob({ chatId: await createChat(), message: 'Где маяк?' });
    await provider.started;

    await api().app.inject({ method: 'POST', url: `/api/generation/jobs/${job.id}/cancel` });
    await provider.aborted;
    const canceled = await waitForGenerationJob(api(), job.id, 'canceled');

    expect(canceled.error).toBeNull();
    expect(troubleLines()).toEqual([]);
  });

  const ANTHROPIC = { activeProvider: 'anthropic', url: 'https://api.anthropic.com/v1' };
  const COMPATIBLE = { activeProvider: 'custom', url: PROVIDER_URL };
  const quotingBody = `Bad request: ${API_KEY} ${SECRET} ${IMAGE_DATA}`;

  it.each<[string, typeof COMPATIBLE, () => Response | Promise<Response>, string]>([
    ['an HTTP error', COMPATIBLE, () => new Response(quotingBody, { status: 400 }), 'Provider returned HTTP 400'],
    ['a reply that is not JSON', COMPATIBLE, () => new Response(`${SECRET} — вот и ответ`), 'SyntaxError'],
    [
      'an error frame in the stream',
      COMPATIBLE,
      () => eventStream([JSON.stringify({ error: { message: quotingBody } })]),
      'ProviderGenerationError',
    ],
    [
      'a cut-off frame in the stream',
      COMPATIBLE,
      () => eventStream([`{"choices":[{"delta":{"content":"${SECRET}`]),
      'ProviderStreamMalformedError',
    ],
    [
      'a transport error',
      COMPATIBLE,
      () => Promise.reject(new TypeError(`Headers.append: "Bearer ${API_KEY}" ${SECRET}`)),
      'TypeError',
    ],
    ['an Anthropic HTTP error', ANTHROPIC, () => new Response(quotingBody, { status: 400 }), 'HTTP 400'],
    ['an Anthropic reply that is not JSON', ANTHROPIC, () => new Response(`${SECRET} — вот и ответ`), 'SyntaxError'],
    [
      'an Anthropic error event',
      ANTHROPIC,
      () => eventStream([JSON.stringify({ error: { message: quotingBody, type: 'api_error' }, type: 'error' })]),
      'ProviderGenerationError',
    ],
  ])('logs %s without the key, prompt, reply or image it quotes, as a job and over HTTP', async (_name, provider, respond, logged) => {
    await api().settings.patch({
      activeProvider: provider.activeProvider,
      backendMode: 'external',
      providerConfigs: {
        [provider.activeProvider]: { apiKey: API_KEY, maxTokens: 512, model: 'claude-opus-4-5', url: provider.url },
      },
    });
    api().http.on('POST', /\/(?:chat\/completions|messages)$/u, respond);

    const failed = await runChatReplyJob(
      api(),
      { chatId: await createChat(), message: `Запомни: ${SECRET}` },
      'failed',
    );
    const overHttp = await api().app.inject({
      method: 'POST',
      payload: { chatId: await createChat() },
      url: '/api/generation/first-message',
    });

    expect(failed.error?.code).toBe('provider_generation_failed');
    expect(overHttp.statusCode).toBe(502);
    const failures = api().logs.lines.filter(({ level }) => level === 'error');
    expect(failures.map(({ code }) => code)).toEqual(['provider_generation_failed', 'provider_generation_failed']);
    expect(JSON.stringify(failures[0])).toContain(logged);
    const log = JSON.stringify(api().logs.lines);
    expect(log).not.toContain(API_KEY);
    expect(log).not.toContain(SECRET.slice(0, 5));
    expect(log).not.toContain(IMAGE_DATA);
  });

  it('keeps the cause of a coded network failure in the log', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:6017'), { code: 'ECONNREFUSED' });
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      Promise.reject(new TypeError('fetch failed', { cause: refused })),
    );

    await runChatReplyJob(api(), { chatId: await createChat(), message: 'Где маяк?' }, 'failed');

    expect(JSON.stringify(troubleLines())).toContain('connect ECONNREFUSED 127.0.0.1:6017');
  });
});
