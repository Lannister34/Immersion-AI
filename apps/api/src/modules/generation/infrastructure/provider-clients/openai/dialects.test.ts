import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../../../test-support/capturing-logger.js';
import { chunkedByteStream } from '../../../../../test-support/chunked-byte-stream.js';
import { createDeferred } from '../../../../../test-support/deferred.js';
import { createHttpStub, type HttpStub } from '../../../../../test-support/http-stub.js';
import { readProviderChatRequest } from '../../../../../test-support/provider-chat-request.js';
import {
  bodyHeldUntilAborted,
  eventStream,
  eventStreamResponse,
  openAiChatCompletion,
  openAiChatStream,
} from '../../../../../test-support/provider-responses.js';
import type { ChatCompletionRequest } from '../../../application/chat-completion-client.js';
import {
  ProviderGenerationError,
  ProviderReplyTruncatedError,
  ProviderStreamIncompleteError,
  ProviderStreamMalformedError,
} from '../../../application/generation-errors.js';
import { ProviderChatCompletionClient } from '../provider-chat-completion-client.js';

const COMPLETIONS_URL = 'http://127.0.0.1:5001/v1/chat/completions';

const BASE_REQUEST: Omit<ChatCompletionRequest, 'onDelta'> = {
  endpoint: {
    apiKey: null,
    apiKind: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:5001',
    contextSize: null,
    model: 'test-model',
  },
  maxTokens: 128,
  messages: [{ parts: [{ text: 'Привет.', type: 'text' }], role: 'user' }],
  sampling: {
    minP: 0,
    presencePenalty: 0,
    repeatPenalty: 1,
    repeatPenaltyRange: 0,
    temperature: 1,
    topK: 0,
    topP: 1,
  },
};

function createClient(http: HttpStub): ProviderChatCompletionClient {
  return new ProviderChatCompletionClient({ httpFetch: http.fetch, logger: createCapturingLogger().logger });
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('OpenAI dialects: request body', () => {
  it('interleaved text and images keep their order, and blank text beside an image is left out', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      messages: [
        {
          parts: [
            { text: 'Картинка A:', type: 'text' },
            { type: 'image', url: 'data:image/png;base64,AAAA' },
            { text: ' \n ', type: 'text' },
            { text: 'Картинка B:', type: 'text' },
            { type: 'image', url: 'data:image/png;base64,BBBB' },
          ],
          role: 'user',
        },
      ],
    });

    expect(readProviderChatRequest(http).messages).toEqual([
      {
        content: [
          { text: 'Картинка A:', type: 'text' },
          { image_url: { url: 'data:image/png;base64,AAAA' }, type: 'image_url' },
          { text: 'Картинка B:', type: 'text' },
          { image_url: { url: 'data:image/png;base64,BBBB' }, type: 'image_url' },
        ],
        role: 'user',
      },
    ]);
  });

  it('joins neighbouring texts with a line break beside images, and never across an image', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      messages: [
        {
          parts: [
            { type: 'image', url: 'data:image/png;base64,AAAA' },
            { type: 'image', url: 'data:image/png;base64,BBBB' },
            { text: 'Легенда.', type: 'text' },
            { text: 'Запрос.', type: 'text' },
          ],
          role: 'user',
        },
        {
          parts: [
            { text: 'Картинка A:', type: 'text' },
            { type: 'image', url: 'data:image/png;base64,AAAA' },
            { text: 'Картинка B:', type: 'text' },
            { text: 'вид сбоку', type: 'text' },
            { type: 'image', url: 'data:image/png;base64,BBBB' },
          ],
          role: 'user',
        },
      ],
    });

    expect(readProviderChatRequest(http).messages).toEqual([
      {
        content: [
          { image_url: { url: 'data:image/png;base64,AAAA' }, type: 'image_url' },
          { image_url: { url: 'data:image/png;base64,BBBB' }, type: 'image_url' },
          { text: 'Легенда.\nЗапрос.', type: 'text' },
        ],
        role: 'user',
      },
      {
        content: [
          { text: 'Картинка A:', type: 'text' },
          { image_url: { url: 'data:image/png;base64,AAAA' }, type: 'image_url' },
          { text: 'Картинка B:\nвид сбоку', type: 'text' },
          { image_url: { url: 'data:image/png;base64,BBBB' }, type: 'image_url' },
        ],
        role: 'user',
      },
    ]);
  });

  it('sends no max_tokens to a local server when the reply has no limit, so llama-server writes until the model stops', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({ ...BASE_REQUEST, maxTokens: null });

    expect(readProviderChatRequest(http)).not.toHaveProperty('max_tokens');
    expect(readProviderChatRequest(http)).toMatchObject({ min_p: 0, top_k: 0 });
  });

  it('sends no max_completion_tokens to the OpenAI cloud when the reply has no limit', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      endpoint: { ...BASE_REQUEST.endpoint, apiKind: 'openai-cloud', model: 'gpt-4o' },
      maxTokens: null,
    });

    expect(readProviderChatRequest(http)).not.toHaveProperty('max_completion_tokens');
    expect(readProviderChatRequest(http)).not.toHaveProperty('max_tokens');
  });

  it('sends the extended sampler set to a local server', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat(BASE_REQUEST);

    expect(readProviderChatRequest(http)).toMatchObject({ max_tokens: 128, min_p: 0, rep_pen: 1, top_k: 0 });
  });

  it('drops parameters the OpenAI cloud rejects and sends the reply limit as max_completion_tokens, which gpt-4o accepts too', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      endpoint: { ...BASE_REQUEST.endpoint, apiKind: 'openai-cloud', model: 'gpt-4o' },
    });

    const body = readProviderChatRequest(http);
    expect(body.max_completion_tokens).toBe(128);
    expect(body.temperature).toBe(1);
    expect(body).not.toHaveProperty('max_tokens');
    expect(body).not.toHaveProperty('min_p');
    expect(body).not.toHaveProperty('rep_pen');
    expect(body).not.toHaveProperty('top_k');
  });

  it('asks the OpenAI cloud for usage only when streaming: a stream leaves it out otherwise, and stream_options without a stream is an error', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));
    const client = createClient(http);
    const cloudRequest: ChatCompletionRequest = {
      ...BASE_REQUEST,
      endpoint: { ...BASE_REQUEST.endpoint, apiKind: 'openai-cloud', model: 'gpt-4o' },
    };

    await client.completeChat({ ...cloudRequest, onDelta: () => undefined });
    await client.completeChat(cloudRequest);

    expect(readProviderChatRequest(http, 0)).toMatchObject({ stream: true, stream_options: { include_usage: true } });
    expect(readProviderChatRequest(http, 1)).not.toHaveProperty('stream_options');
  });

  it('sends no stream_options of its own to a local server, which may refuse them', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined });

    expect(readProviderChatRequest(http)).not.toHaveProperty('stream_options');
  });

  it('leaves samplers alone for reasoning models, which only accept defaults', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      endpoint: { ...BASE_REQUEST.endpoint, apiKind: 'openai-cloud', model: 'o3-mini' },
    });

    const body = readProviderChatRequest(http);
    expect(body.max_completion_tokens).toBe(128);
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('top_p');
    expect(body).not.toHaveProperty('presence_penalty');
  });

  it('sends server extensions to a local server only, since the OpenAI cloud rejects unknown fields', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      serverExtensions: { enable_thinking: false },
    });
    await createClient(http).completeChat({
      ...BASE_REQUEST,
      endpoint: { ...BASE_REQUEST.endpoint, apiKind: 'openai-cloud', model: 'gpt-4o' },
      serverExtensions: { enable_thinking: false },
    });

    expect(readProviderChatRequest(http, 0)).toMatchObject({ enable_thinking: false });
    expect(readProviderChatRequest(http, 1)).not.toHaveProperty('enable_thinking');
  });

  it('lets our own fields win over server extensions of the same name', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));

    await createClient(http).completeChat({
      ...BASE_REQUEST,
      serverExtensions: { max_tokens: 1, model: 'other-model', stream: true, top_k: 99 },
    });

    expect(readProviderChatRequest(http)).toMatchObject({
      max_tokens: 128,
      model: 'test-model',
      stream: false,
      top_k: 0,
    });
  });
});

describe('OpenAI dialects: replies', () => {
  it('fails an empty reply unless the caller allows it, since thinking can use up the whole limit', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('<think>Весь лимит ушёл сюда'));
    const client = createClient(http);

    await expect(client.completeChat(BASE_REQUEST)).rejects.toThrow('Provider returned an empty reply.');
    await expect(client.completeChat({ ...BASE_REQUEST, allowEmptyContent: true })).resolves.toEqual({
      content: '',
      finishReason: 'stop',
      reasoning: 'Весь лимит ушёл сюда',
      usage: null,
    });
  });

  it('reports a reply that spent the whole token limit on thinking as hitting the limit, not as empty', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      Response.json({
        choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'Размышляю о глине' } }],
      }),
    );

    const completion = createClient(http).completeChat(BASE_REQUEST);

    await expect(completion).rejects.toBeInstanceOf(ProviderReplyTruncatedError);
    await expect(completion).rejects.toThrow('Ответ модели упёрся в лимит токенов');
  });

  it('fails a reply cut off at the token limit only when the caller needs it complete', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('{"name": "Ари', 'length'));
    const client = createClient(http);

    await expect(client.completeChat({ ...BASE_REQUEST, requireCompleteReply: true })).rejects.toBeInstanceOf(
      ProviderReplyTruncatedError,
    );

    await expect(client.completeChat(BASE_REQUEST)).resolves.toEqual({
      content: '{"name": "Ари',
      finishReason: 'length',
      reasoning: '',
      usage: null,
    });
  });

  it('accepts a complete reply when the caller needs it complete', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('{"name": "Ария"}', 'stop'));

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, requireCompleteReply: true })).resolves.toEqual({
      content: '{"name": "Ария"}',
      finishReason: 'stop',
      reasoning: '',
      usage: null,
    });
  });

  it.each([
    ['content_filter', 'content_filter'],
    ['tool_calls', null],
    ['constructor', null],
    [null, null],
  ])('reads the finish reason %s of a JSON reply as %s', async (wireReason, finishReason) => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      Response.json({ choices: [{ finish_reason: wireReason, message: { content: 'Начало' } }] }),
    );

    const response = await createClient(http).completeChat(BASE_REQUEST);

    expect(response.finishReason).toBe(finishReason);
  });

  it('reads the usage of a JSON reply', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: 'Ответ.' } }],
        usage: { completion_tokens: 2, prompt_tokens: 5, total_tokens: 7 },
      }),
    );

    const response = await createClient(http).completeChat(BASE_REQUEST);

    expect(response.usage).toEqual({ completionTokens: 2, promptTokens: 5 });
  });

  it('cuts a long provider error body down to its first 500 characters', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => new Response('x'.repeat(2000), { status: 500 }));

    await expect(createClient(http).completeChat(BASE_REQUEST)).rejects.toThrow(
      /^Provider returned HTTP 500: x{500}$/u,
    );
  });

  it('explains a llama-server that sent no response headers in time instead of answering "fetch failed"', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      Promise.reject(
        new TypeError('fetch failed', {
          cause: Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' }),
        }),
      ),
    );

    const completion = createClient(http).completeChat(BASE_REQUEST);

    await expect(completion).rejects.toBeInstanceOf(ProviderGenerationError);
    await expect(completion).rejects.toThrow(/^Модель слишком долго не начинала отвечать/u);
  });
});

describe('OpenAI dialects: streaming', () => {
  it('reports every chunk in order and returns the joined reply', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Прив' }, { content: 'ет, ' }, { content: 'мир.' }]),
    );
    const deltas: string[] = [];
    const client = createClient(http);

    const response = await client.completeChat({ ...BASE_REQUEST, onDelta: (delta) => deltas.push(delta) });

    expect(deltas).toEqual(['Прив', 'ет, ', 'мир.']);
    expect(response.content).toBe('Привет, мир.');
  });

  it('explains a stream that went silent until the body timeout instead of "terminated"', async () => {
    const http = createHttpStub();
    http.on(
      'POST',
      COMPLETIONS_URL,
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encode('data: {"choices":[{"delta":{"content":"Прив"}}]}\n\n'));
              controller.error(
                new TypeError('terminated', {
                  cause: Object.assign(new Error('Body Timeout Error'), { code: 'UND_ERR_BODY_TIMEOUT' }),
                }),
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    await expect(completion).rejects.toThrow(/^Модель надолго замолчала посреди ответа/u);
  });

  it('asks for a stream only when a delta callback is given', async () => {
    const http = createHttpStub();
    http.once('POST', COMPLETIONS_URL, () => openAiChatStream([{ content: 'раз' }]));
    http.once('POST', COMPLETIONS_URL, () => openAiChatCompletion('раз'));
    const client = createClient(http);

    await client.completeChat({ ...BASE_REQUEST, onDelta: () => undefined });
    await client.completeChat(BASE_REQUEST);

    expect(readProviderChatRequest(http, 0).stream).toBe(true);
    expect(readProviderChatRequest(http, 1).stream).toBe(false);
  });

  it('falls back to the plain response when the server answers a stream request with JSON, going by content-type', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => openAiChatCompletion('Целый ответ.'));
    const deltas: string[] = [];
    const client = createClient(http);

    const response = await client.completeChat({ ...BASE_REQUEST, onDelta: (delta) => deltas.push(delta) });

    expect(deltas).toEqual([]);
    expect(response.content).toBe('Целый ответ.');
  });

  it('survives a chunk split across two reads of the stream', async () => {
    const chunk = `data: ${JSON.stringify({ choices: [{ delta: { content: 'склеено' } }] })}\n\n`;
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encode(chunk.slice(0, 20)));
            controller.enqueue(encode(chunk.slice(20)));
            controller.enqueue(encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
      ),
    );

    const deltas: string[] = [];
    const client = createClient(http);
    const response = await client.completeChat({ ...BASE_REQUEST, onDelta: (delta) => deltas.push(delta) });

    expect(deltas).toEqual(['склеено']);
    expect(response.content).toBe('склеено');
  });

  it('fails on an in-band error chunk instead of returning the reply streamed so far', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Half a rep' } }] }),
        JSON.stringify({ error: { message: 'CUDA error: out of memory', type: 'server_error' } }),
        '[DONE]',
      ]),
    );
    const deltas: string[] = [];

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: (delta) => deltas.push(delta),
    });

    await expect(completion).rejects.toBeInstanceOf(ProviderGenerationError);
    await expect(completion).rejects.toThrow(/CUDA error: out of memory/u);
    expect(deltas).toEqual(['Half a rep']);
  });

  it('cancels the provider stream when a chunk fails, so the server stops generating', async () => {
    let canceled = false;
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encode(`data: ${JSON.stringify({ error: 'out of memory' })}\n\n`));
          },
          cancel() {
            canceled = true;
          },
        }),
      ),
    );

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toThrow(
      /out of memory/u,
    );
    expect(canceled).toBe(true);
  });

  it('reports the provider error even when cancelling the stream fails as well', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encode(`data: ${JSON.stringify({ error: 'out of memory' })}\n\n`));
          },
          cancel() {
            throw new Error('cancel failed');
          },
        }),
      ),
    );

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toThrow(
      /out of memory/u,
    );
  });

  it('reads the token-limit finish reason from the final stream chunk', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { reasoning_content: 'Размышляю' }, finish_reason: null }] }),
        JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] }),
        '[DONE]',
      ]),
    );

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toBeInstanceOf(
      ProviderReplyTruncatedError,
    );
  });

  it('fails on an in-band error given as a bare string', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => eventStream([JSON.stringify({ error: 'upstream closed the connection' })]));

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toThrow(
      /upstream closed the connection/u,
    );
  });

  it('fails on the error line llama-server writes when generation breaks mid-stream', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Нача' } }] })}\n\n` +
          `error: ${JSON.stringify({ code: 500, message: 'Context size has been exceeded.', type: 'server_error' })}\n\n`,
      ),
    );

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    await expect(completion).rejects.toBeInstanceOf(ProviderGenerationError);
    await expect(completion).rejects.toThrow(/^Context size has been exceeded\.$/u);
  });

  it('reports the raw text of a llama-server error line that is not JSON', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => eventStreamResponse('error: slot unavailable\n\n'));

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toThrow(
      /^slot unavailable$/u,
    );
  });

  it('treats a stream with neither [DONE] nor finish_reason as truncated', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Оборванный ' }, { content: 'отв' }], { terminal: 'none' }),
    );
    const deltas: string[] = [];

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: (delta) => deltas.push(delta),
    });

    await expect(completion).rejects.toBeInstanceOf(ProviderStreamIncompleteError);
    await expect(completion).rejects.toThrow('Модель прервала ответ до его завершения. Попробуйте ещё раз.');
    expect(deltas).toEqual(['Оборванный ', 'отв']);
  });

  it('treats an empty event stream as truncated', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () => eventStreamResponse(''));

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toBeInstanceOf(
      ProviderStreamIncompleteError,
    );
  });

  it('accepts a stream that ends with finish_reason but no [DONE]', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Целый ' }, { content: 'ответ.' }], { terminal: 'finish-reason' }),
    );

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    expect(response).toEqual({ content: 'Целый ответ.', finishReason: 'stop', reasoning: '', usage: null });
  });

  it('accepts a final [DONE] frame that has no trailing blank line', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Готово.' } }] })}\n\ndata: [DONE]`),
    );

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    expect(response.content).toBe('Готово.');
  });

  it('keeps reading after finish_reason until [DONE], so a later error frame still fails the reply', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Ответ.' }, finish_reason: 'stop' }] }),
        JSON.stringify({ choices: [], usage: { completion_tokens: 2, prompt_tokens: 5 } }),
        JSON.stringify({ error: { message: 'stream aborted after stop' } }),
        '[DONE]',
      ]),
    );

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toThrow(
      /^stream aborted after stop$/u,
    );
  });

  it('reads the usage of a chunk with no choices after finish_reason', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Ответ.' }, finish_reason: 'stop' }] }),
        JSON.stringify({ choices: [], usage: { completion_tokens: 2, prompt_tokens: 5 } }),
        '[DONE]',
      ]),
    );

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    expect(response).toEqual({
      content: 'Ответ.',
      finishReason: 'stop',
      reasoning: '',
      usage: { completionTokens: 2, promptTokens: 5 },
    });
  });

  it('keeps the last counts of a server that repeats a running usage in every chunk, and skips its nulls', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({
          choices: [{ delta: { content: 'От' } }],
          usage: { completion_tokens: 1, prompt_tokens: 5 },
        }),
        JSON.stringify({
          choices: [{ delta: { content: 'вет.' }, finish_reason: 'stop' }],
          usage: { completion_tokens: 2, prompt_tokens: 5 },
        }),
        JSON.stringify({ choices: [], usage: null }),
        '[DONE]',
      ]),
    );

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    expect(response.usage).toEqual({ completionTokens: 2, promptTokens: 5 });
  });

  it('keeps the token-limit reason when a later chunk says stop', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStream([
        JSON.stringify({ choices: [{ delta: { content: 'Оборв' }, finish_reason: 'length' }] }),
        JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
        '[DONE]',
      ]),
    );

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    expect(response.finishReason).toBe('length');
  });

  it.each([
    ['not an object', 'много'],
    ['missing a count', { prompt_tokens: 5 }],
    ['negative', { completion_tokens: -1, prompt_tokens: 5 }],
    ['text instead of numbers', { completion_tokens: '2', prompt_tokens: '5' }],
  ])('keeps the reply and its finish reason when the usage is %s', async (_case, usage) => {
    const http = createHttpStub();
    const expected = { content: 'Оборв', finishReason: 'length', reasoning: '', usage: null };
    const client = createClient(http);

    http.once('POST', COMPLETIONS_URL, () =>
      Response.json({ choices: [{ finish_reason: 'length', message: { content: 'Оборв' } }], usage }),
    );
    http.once('POST', COMPLETIONS_URL, () =>
      eventStream([JSON.stringify({ choices: [{ delta: { content: 'Оборв' }, finish_reason: 'length' }], usage })]),
    );

    await expect(client.completeChat(BASE_REQUEST)).resolves.toEqual(expected);
    await expect(client.completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).resolves.toEqual(expected);
  });

  it('a malformed frame cancels the upstream body', async () => {
    let cancelled = false;
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        chunkedByteStream(
          [`data: ${JSON.stringify({ choices: [{ delta: { content: 'Нача' } }] })}\n\n`, 'data: {oops\n\n'],
          {
            ending: 'hold',
            onCancel: () => {
              cancelled = true;
            },
          },
        ),
      ),
    );

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
    });

    await expect(completion).rejects.toBeInstanceOf(ProviderStreamMalformedError);
    await expect(completion).rejects.toThrow('Модель прислала повреждённый фрагмент ответа. Попробуйте ещё раз.');
    expect(cancelled).toBe(true);
  });

  it('fails a stream that ends inside a frame as malformed, not as a reply', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      eventStreamResponse(
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Нача' } }] })}\n\ndata: {"choices":[{"delta":`,
      ),
    );

    await expect(createClient(http).completeChat({ ...BASE_REQUEST, onDelta: () => undefined })).rejects.toBeInstanceOf(
      ProviderStreamMalformedError,
    );
  });

  it('streams the separate reasoning fields of DeepSeek-style servers straight to the reasoning channel', async () => {
    const http = createHttpStub();
    http.on('POST', COMPLETIONS_URL, () =>
      openAiChatStream([{ reasoning_content: 'Ду' }, { reasoning: 'маю' }, { content: 'Ответ.' }]),
    );
    const deltas: Array<[string, string]> = [];

    const response = await createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: (delta, channel) => deltas.push([channel, delta]),
    });

    expect(deltas).toEqual([
      ['reasoning', 'Ду'],
      ['reasoning', 'маю'],
      ['reply', 'Ответ.'],
    ]);
    expect(response).toEqual({ content: 'Ответ.', finishReason: null, reasoning: 'Думаю', usage: null });
  });

  it('hands the caller signal to the HTTP port, so cancelling a generation stops the provider request', async () => {
    const http = createHttpStub();
    const held = http.hold('POST', COMPLETIONS_URL);
    const controller = new AbortController();

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      onDelta: () => undefined,
      signal: controller.signal,
    });
    const sent = await held.started;
    controller.abort();

    expect(sent.signal?.aborted).toBe(true);
    await expect(completion).rejects.toMatchObject({ name: 'AbortError' });
  });

  it.each([
    ['JSON reply', 'application/json', '{"choices":', false],
    ['streamed reply', 'text/event-stream', 'data: {"choices":[{"delta":{"content":"Пе"}}]}\n\n', true],
  ])('rethrows the caller abort itself, not a provider failure, when it cuts the %s short', async (_name, contentType, firstChunk, streamed) => {
    const http = createHttpStub();
    const controller = new AbortController();
    const replyStarted = createDeferred();
    http.on('POST', COMPLETIONS_URL, (request) => {
      replyStarted.resolve();

      return bodyHeldUntilAborted(request.signal, contentType, firstChunk);
    });

    const completion = createClient(http).completeChat({
      ...BASE_REQUEST,
      ...(streamed ? { onDelta: () => undefined } : {}),
      signal: controller.signal,
    });
    await replyStarted.promise;
    controller.abort(new DOMException('Клиент ушёл.', 'AbortError'));

    await expect(completion).rejects.toBe(controller.signal.reason);
  });
});
