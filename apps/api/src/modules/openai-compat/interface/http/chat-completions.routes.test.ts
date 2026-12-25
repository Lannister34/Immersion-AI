import { beforeEach, describe, expect, it } from 'vitest';

import {
  OpenAiChatCompletionChunkFixtureSchema,
  OpenAiErrorFixtureSchema,
} from '../../../../test-support/openai-response-fixture-schemas.js';
import { readProviderChatRequest } from '../../../../test-support/provider-chat-request.js';
import {
  anthropicMessage,
  anthropicMessageStream,
  eventStream,
  openAiChatCompletion,
  openAiChatStream,
} from '../../../../test-support/provider-responses.js';
import { createServerSentEventDataDecoder } from '../../../../test-support/server-sent-event-data.js';
import { storedPresetProviderSampling } from '../../../../test-support/stored-preset-provider-sampling.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';
import {
  OpenAiChatCompletionChunkSchema,
  OpenAiChatCompletionResponseSchema,
} from '../../domain/openai-chat-completion-response-schema.js';
import { OpenAiModelListSchema } from '../../domain/openai-model-list-schema.js';

const PROVIDER_URL = 'http://127.0.0.1:6016';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;

function dataLinesOf(body: string): string[] {
  const decoder = createServerSentEventDataDecoder();
  const lines = decoder.push(body);
  decoder.end();

  return lines;
}

function sseFrame(data: string): string {
  return `data: ${data}\n\n`;
}

describe('OpenAI-compatible chat completions route', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    await api().settings.patch({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: { custom: { model: 'fixture-model', url: PROVIDER_URL } },
    });
  });

  it('streams nothing but data frames and ends with [DONE]', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatStream([{ content: 'Пер' }, { content: 'вый' }]));

    const response = await api().app.inject({
      method: 'POST',
      payload: { messages: [{ content: 'Привет.', role: 'user' }], stream: true },
      url: '/v1/chat/completions',
    });
    const lines = dataLinesOf(response.body);
    const choices = lines
      .slice(0, -1)
      .map((line) => OpenAiChatCompletionChunkFixtureSchema.parse(JSON.parse(line)).choices[0]);

    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'content-type': 'text/event-stream; charset=utf-8',
      'x-accel-buffering': 'no',
    });
    expect(response.body).toBe(lines.map(sseFrame).join(''));
    expect(choices).toMatchObject([
      { delta: { content: '', role: 'assistant' }, finish_reason: null },
      { delta: { content: 'Пер' }, finish_reason: null },
      { delta: { content: 'вый' }, finish_reason: null },
      { delta: {}, finish_reason: 'stop' },
    ]);
    expect(lines.at(-1)).toBe('[DONE]');
  });

  it('a truncated upstream stream ends the /v1 stream with an error frame and [DONE]', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Нача' }, { content: 'ло' }], { terminal: 'none' }),
    );

    const response = await api().app.inject({
      method: 'POST',
      payload: { messages: [{ content: 'Привет.', role: 'user' }], stream: true },
      url: '/v1/chat/completions',
    });
    const lines = dataLinesOf(response.body);
    const chunks = lines.slice(0, -2).map((line) => OpenAiChatCompletionChunkFixtureSchema.parse(JSON.parse(line)));

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(chunks.map((chunk) => chunk.choices[0].delta.content ?? '').join('')).toBe('Начало');
    expect(chunks.some((chunk) => chunk.choices[0].finish_reason !== null)).toBe(false);
    expect(OpenAiErrorFixtureSchema.parse(JSON.parse(lines.at(-2) ?? '{}')).error).toEqual({
      code: 'provider_failed',
      message: 'Модель прервала ответ до его завершения. Попробуйте ещё раз.',
      type: 'upstream_error',
    });
    expect(lines.at(-1)).toBe('[DONE]');
  });

  async function postChat(fields: Record<string, unknown> = {}) {
    const response = await api().app.inject({
      method: 'POST',
      payload: { messages: [{ content: 'Привет.', role: 'user' }], ...fields },
      url: '/v1/chat/completions',
    });

    expect(response.statusCode, response.body).toBe(200);

    return response;
  }

  async function streamedChunks(fields: Record<string, unknown> = {}) {
    const lines = dataLinesOf((await postChat({ ...fields, stream: true })).body);

    expect(lines.at(-1)).toBe('[DONE]');

    return lines.slice(0, -1).map((line) => OpenAiChatCompletionChunkSchema.parse(JSON.parse(line)));
  }

  it.each([
    'length',
    'content_filter',
  ] as const)('reports the provider finish reason %s of a reply with content, streamed and not', async (finishReason) => {
    api().http.once('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Оборванный отв', finishReason));
    api().http.once('POST', CHAT_COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Оборванный отв' }, finish_reason: null }] }),
        JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }] }),
        '[DONE]',
      ]),
    );

    const plain = OpenAiChatCompletionResponseSchema.parse((await postChat()).json());
    const chunks = await streamedChunks();

    expect(plain.choices).toEqual([
      { finish_reason: finishReason, index: 0, message: { content: 'Оборванный отв', role: 'assistant' } },
    ]);
    expect(chunks.at(-1)?.choices).toEqual([{ delta: {}, finish_reason: finishReason, index: 0 }]);
    expect(chunks.slice(0, -1).every((chunk) => chunk.choices[0]?.finish_reason === null)).toBe(true);
  });

  it('reports stop for a reply with content whose provider names a reason /v1 does not know', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      Response.json({ choices: [{ finish_reason: 'eos_token', message: { content: 'Готово.' } }] }),
    );

    const plain = OpenAiChatCompletionResponseSchema.parse((await postChat()).json());

    expect(plain.choices[0]?.finish_reason).toBe('stop');
  });

  it('answers with the usage the provider reports', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: 'Готово.' } }],
        usage: { completion_tokens: 4, prompt_tokens: 1200, total_tokens: 1204 },
      }),
    );

    const plain = OpenAiChatCompletionResponseSchema.parse((await postChat()).json());

    expect(plain.usage).toEqual({ completion_tokens: 4, prompt_tokens: 1200, total_tokens: 1204 });
  });

  it('ends a stream with a usage chunk without choices only when stream_options asks for it', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Готово.' }, finish_reason: 'stop' }] }),
        JSON.stringify({ choices: [], usage: { completion_tokens: 4, prompt_tokens: 1200 } }),
        '[DONE]',
      ]),
    );

    const unasked = await streamedChunks();
    const asked = await streamedChunks({ stream_options: { include_usage: true } });

    expect(readProviderChatRequest(api().http, 0)).not.toHaveProperty('stream_options');
    expect(readProviderChatRequest(api().http, 1)).toMatchObject({ stream_options: { include_usage: true } });
    expect(unasked.every((chunk) => chunk.choices.length === 1 && chunk.usage === undefined)).toBe(true);
    expect(asked.map((chunk) => chunk.choices.length)).toEqual([1, 1, 1, 0]);
    expect(asked.at(-1)).toEqual({
      choices: [],
      created: asked[0]?.created,
      id: asked[0]?.id,
      model: 'fixture-model',
      object: 'chat.completion.chunk',
      usage: { completion_tokens: 4, prompt_tokens: 1200, total_tokens: 1204 },
    });
  });

  it('reports the stop reason and usage of an Anthropic stream', async () => {
    await api().settings.patch({
      activeProvider: 'anthropic',
      providerConfigs: {
        anthropic: { apiKey: 'sk-ant-test', model: 'claude-sonnet-4-5', url: 'https://api.anthropic.com/v1' },
      },
    });
    api().http.on('POST', 'https://api.anthropic.com/v1/messages', () =>
      anthropicMessageStream([
        { message: { usage: { input_tokens: 25, output_tokens: 1 } }, type: 'message_start' },
        { delta: { text: 'Оборв', type: 'text_delta' }, type: 'content_block_delta' },
        { delta: { stop_reason: 'max_tokens' }, type: 'message_delta', usage: { output_tokens: 8 } },
        { type: 'message_stop' },
      ]),
    );

    const chunks = await streamedChunks({ max_tokens: 8, stream_options: { include_usage: true } });

    expect(chunks.at(-2)?.choices).toEqual([{ delta: {}, finish_reason: 'length', index: 0 }]);
    expect(chunks.at(-1)?.usage).toEqual({ completion_tokens: 8, prompt_tokens: 25, total_tokens: 33 });
  });

  it('an images-first request reaches the provider images first', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));
    const content = [
      { image_url: { url: 'data:image/png;base64,AAAA' }, type: 'image_url' },
      { image_url: { url: 'data:image/png;base64,BBBB' }, type: 'image_url' },
      { text: 'Сравни.', type: 'text' },
    ];

    await postChat({ messages: [{ content, role: 'user' }] });

    expect(readProviderChatRequest(api().http).messages).toEqual([{ content, role: 'user' }]);
  });

  it('interleaved text and images keep their order on the way to Anthropic', async () => {
    await api().settings.patch({
      activeProvider: 'anthropic',
      providerConfigs: {
        anthropic: { apiKey: 'sk-ant-test', model: 'claude-sonnet-4-5', url: 'https://api.anthropic.com/v1' },
      },
    });
    api().http.on('POST', 'https://api.anthropic.com/v1/messages', () => anthropicMessage('Готово.'));

    await postChat({
      max_tokens: 8,
      messages: [
        {
          content: [
            { text: 'Картинка A:', type: 'text' },
            { image_url: { url: 'data:image/png;base64,AAAA' }, type: 'image_url' },
            { text: 'Картинка B:', type: 'text' },
            { image_url: { url: 'data:image/png;base64,BBBB' }, type: 'image_url' },
          ],
          role: 'user',
        },
      ],
    });

    expect(readProviderChatRequest(api().http).messages).toEqual([
      {
        content: [
          { text: 'Картинка A:', type: 'text' },
          { source: { data: 'AAAA', media_type: 'image/png', type: 'base64' }, type: 'image' },
          { text: 'Картинка B:', type: 'text' },
          { source: { data: 'BBBB', media_type: 'image/png', type: 'base64' }, type: 'image' },
        ],
        role: 'user',
      },
    ]);
  });

  it('sends several text parts without an image as one string, which every OpenAI-compatible server reads', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));

    await postChat({
      messages: [
        {
          content: [
            { text: 'Раз.', type: 'text' },
            { text: 'Два.', type: 'text' },
          ],
          role: 'user',
        },
      ],
    });

    expect(readProviderChatRequest(api().http).messages).toEqual([{ content: 'Раз.\nДва.', role: 'user' }]);
  });

  it('uses the model-bound preset for the requested model', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));
    const boundPreset = await api().settings.samplerPreset('smoke-model-preset');
    const activePreset = await api().settings.samplerPreset('default');

    await postChat({ model: 'smoke-model' });
    await postChat();

    expect(readProviderChatRequest(api().http, 0)).toEqual({
      ...storedPresetProviderSampling(boundPreset),
      max_tokens: boundPreset.max_length,
      messages: [{ content: 'Привет.', role: 'user' }],
      model: 'smoke-model',
      stream: false,
    });
    expect(readProviderChatRequest(api().http, 1)).toEqual({
      ...storedPresetProviderSampling(activePreset),
      max_tokens: activePreset.max_length,
      messages: [{ content: 'Привет.', role: 'user' }],
      model: 'fixture-model',
      stream: false,
    });
  });

  it('forwards request keys the schema does not declare', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));
    const undeclared = {
      chat_template_kwargs: { enable_thinking: false },
      grammar: null,
      repeat_penalty: 1.3,
      stop: ['<<СТОП>>'],
      'ключ с пробелом': 0,
    };

    await postChat(undeclared);

    expect(readProviderChatRequest(api().http)).toMatchObject(undeclared);
  });

  it('does not forward declared keys', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));
    const activePreset = await api().settings.samplerPreset('default');

    await postChat({
      max_completion_tokens: 9,
      max_tokens: 5,
      model: 'gpt-4',
      n: 1,
      presence_penalty: 0,
      stream: false,
      temperature: 0,
      tool_choice: '',
      tools: [],
      top_p: 0,
    });

    expect(readProviderChatRequest(api().http)).toEqual({
      ...storedPresetProviderSampling(activePreset),
      max_tokens: 9,
      messages: [{ content: 'Привет.', role: 'user' }],
      model: 'fixture-model',
      presence_penalty: 0,
      stream: false,
      temperature: 0,
      top_p: 0,
    });
  });

  it.each([
    '',
    '  ',
    'Default',
    'IMMERSION',
    'Immersion-AI',
    'GPT-3.5-Turbo',
    ' gpt-4 ',
  ])('replaces each documented model alias with the configured model, ignoring case: "%s"', async (model) => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));

    await postChat({ model });

    expect(readProviderChatRequest(api().http).model).toBe('fixture-model');
  });

  it.each([
    'gpt-4o',
    'Immersion-AI-2',
    'constructor',
    'Квен-14B.gguf',
  ])('passes any other model name through: %s', async (model) => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Готово.'));

    await postChat({ model });

    expect(readProviderChatRequest(api().http).model).toBe(model);
  });

  it('lists the models in the declared shape', async () => {
    api().http.on('GET', `${PROVIDER_URL}/v1/models`, () => Response.json({ data: [{ id: 'qwen3' }] }));

    const response = await api().app.inject({ method: 'GET', url: '/v1/models' });

    expect(OpenAiModelListSchema.parse(response.json()).data.map((model) => model.id)).toEqual(['qwen3']);
  });
});
