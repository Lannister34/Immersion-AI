import type { ProviderApiKind } from '@immersion/contracts/providers';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { createCapturingLogger } from '../../../../test-support/capturing-logger.js';
import { createHttpStub, type HttpStub } from '../../../../test-support/http-stub.js';
import { anthropicMessage, openAiChatCompletion } from '../../../../test-support/provider-responses.js';
import type { ChatCompletionRequest } from '../../application/chat-completion-client.js';
import type { ChatDialect } from './chat-dialect.js';
import type { ChatDialects } from './chat-dialects.js';
import { ProviderChatCompletionClient } from './provider-chat-completion-client.js';

interface WireRequest {
  readonly bodyText: string;
  readonly headers: Record<string, string>;
  readonly line: string;
}

const STREAMING = { onDelta: () => undefined };

const OPENAI_MESSAGES =
  '[{"content":"Ты — рассказчик.","role":"system"},{"content":"Привет.","role":"user"},' +
  '{"content":"Здравствуй.","role":"assistant"},{"content":[' +
  '{"image_url":{"url":"data:image/png;base64,AAAB"},"type":"image_url"},{"text":"Что тут?","type":"text"}],"role":"user"}]';
const LOCAL_SAMPLING =
  '"min_p":0.05,"presence_penalty":0.5,"rep_pen":1.1,"rep_pen_range":256,"temperature":0.7,"top_k":40,"top_p":0.9';
const CLOUD_SAMPLING = '"presence_penalty":0.5,"temperature":0.7,"top_p":0.9';
const ANTHROPIC_MESSAGES =
  '[{"content":[{"text":"Привет.","type":"text"}],"role":"user"},' +
  '{"content":[{"text":"Здравствуй.","type":"text"}],"role":"assistant"},' +
  '{"content":[{"source":{"data":"AAAB","media_type":"image/png","type":"base64"},"type":"image"},' +
  '{"text":"Что тут?","type":"text"}],"role":"user"}]';

const ANTHROPIC_HEADERS = {
  accept: 'application/json',
  'anthropic-version': '2023-06-01',
  'content-type': 'application/json',
  'x-api-key': 'sk-test',
};

function openAiRequest(bodyText: string): WireRequest {
  return {
    bodyText,
    headers: { accept: 'application/json', authorization: 'Bearer sk-test', 'content-type': 'application/json' },
    line: 'POST https://provider.test/v1/chat/completions',
  };
}

function anthropicRequest(bodyText: string): WireRequest {
  return { bodyText, headers: ANTHROPIC_HEADERS, line: 'POST https://provider.test/v1/messages' };
}

function requestFor(apiKind: ProviderApiKind, model: string): ChatCompletionRequest {
  return {
    endpoint: { apiKey: 'sk-test', apiKind, baseUrl: 'https://provider.test/v1/', contextSize: null, model },
    maxTokens: 64,
    messages: [
      { parts: [{ text: 'Ты — рассказчик.', type: 'text' }], role: 'system' },
      { parts: [{ text: 'Привет.', type: 'text' }], role: 'user' },
      { parts: [{ text: 'Здравствуй.', type: 'text' }], role: 'assistant' },
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,AAAB' },
          { text: 'Что тут?', type: 'text' },
        ],
        role: 'user',
      },
    ],
    sampling: {
      minP: 0.05,
      presencePenalty: 0.5,
      repeatPenalty: 1.1,
      repeatPenaltyRange: 256,
      temperature: 0.7,
      topK: 40,
      topP: 0.9,
    },
    serverExtensions: { chat_template_kwargs: { enable_thinking: false }, model: 'ignored', seed: 7 },
  };
}

function stubProvider(): HttpStub {
  const http = createHttpStub();
  http.on('POST', /\/chat\/completions$/u, () => openAiChatCompletion('Ответ.'));
  http.on('POST', /\/messages$/u, () => anthropicMessage('Ответ.'));
  http.on('GET', 'https://provider.test/v1/models/claude-sonnet-4-5', () => Response.json({ max_tokens: 64_000 }));

  return http;
}

describe('ChatDialects', () => {
  it('needs a dialect for every API kind, so a new kind does not compile without one', () => {
    expectTypeOf<ChatDialects>().toEqualTypeOf<Readonly<Record<ProviderApiKind, ChatDialect>>>();
  });
});

describe('the request each API kind puts on the wire, byte for byte', () => {
  it.each<[string, ChatCompletionRequest, WireRequest[]]>([
    [
      'a local server, whose extensions come first and lose to our own fields',
      requestFor('openai-compatible', 'local-model'),
      [
        openAiRequest(
          `{"chat_template_kwargs":{"enable_thinking":false},"model":"local-model","seed":7,"messages":${OPENAI_MESSAGES},"stream":false,"max_tokens":64,${LOCAL_SAMPLING}}`,
        ),
      ],
    ],
    [
      'a local server, streaming, without a reply limit or extensions',
      { ...requestFor('openai-compatible', 'local-model'), ...STREAMING, maxTokens: null, serverExtensions: undefined },
      [openAiRequest(`{"model":"local-model","messages":${OPENAI_MESSAGES},"stream":true,${LOCAL_SAMPLING}}`)],
    ],
    [
      'the OpenAI cloud',
      requestFor('openai-cloud', 'gpt-4o'),
      [
        openAiRequest(
          `{"model":"gpt-4o","messages":${OPENAI_MESSAGES},"stream":false,"max_completion_tokens":64,${CLOUD_SAMPLING}}`,
        ),
      ],
    ],
    [
      'the OpenAI cloud, streaming',
      { ...requestFor('openai-cloud', 'gpt-4o'), ...STREAMING },
      [
        openAiRequest(
          `{"model":"gpt-4o","messages":${OPENAI_MESSAGES},"stream":true,"stream_options":{"include_usage":true},"max_completion_tokens":64,${CLOUD_SAMPLING}}`,
        ),
      ],
    ],
    [
      'an OpenAI reasoning model',
      requestFor('openai-cloud', 'o3-mini'),
      [openAiRequest(`{"model":"o3-mini","messages":${OPENAI_MESSAGES},"stream":false,"max_completion_tokens":64}`)],
    ],
    [
      'Anthropic',
      requestFor('anthropic', 'claude-sonnet-4-5'),
      [
        anthropicRequest(
          `{"model":"claude-sonnet-4-5","messages":${ANTHROPIC_MESSAGES},"max_tokens":64,"stream":false,"system":"Ты — рассказчик.","temperature":0.7,"top_k":40}`,
        ),
      ],
    ],
    [
      'Anthropic, streaming, without a system message',
      {
        ...requestFor('anthropic', 'claude-sonnet-4-5'),
        ...STREAMING,
        messages: [{ parts: [{ text: 'Привет.', type: 'text' }], role: 'user' }],
      },
      [
        anthropicRequest(
          '{"model":"claude-sonnet-4-5","messages":[{"content":[{"text":"Привет.","type":"text"}],"role":"user"}],"max_tokens":64,"stream":true,"temperature":0.7,"top_k":40}',
        ),
      ],
    ],
    [
      'Anthropic without a reply limit, which asks for the output cap of the model first',
      { ...requestFor('anthropic', 'claude-sonnet-4-5'), maxTokens: null },
      [
        {
          bodyText: '',
          headers: ANTHROPIC_HEADERS,
          line: 'GET https://provider.test/v1/models/claude-sonnet-4-5',
        },
        anthropicRequest(
          `{"model":"claude-sonnet-4-5","messages":${ANTHROPIC_MESSAGES},"max_tokens":64000,"stream":false,"system":"Ты — рассказчик.","temperature":0.7,"top_k":40}`,
        ),
      ],
    ],
  ])('%s', async (_name, request, expected) => {
    const http = stubProvider();
    const client = new ProviderChatCompletionClient({ httpFetch: http.fetch, logger: createCapturingLogger().logger });

    await client.completeChat(request);

    expect(
      http.requests.map(({ bodyText, headers, method, url }) => ({
        bodyText,
        headers: Object.fromEntries(headers),
        line: `${method} ${url}`,
      })),
    ).toEqual(expected);
    expect(http.fetch.mock.calls.map(([, init]) => init.redirect)).toEqual(expected.map(() => 'manual'));
  });
});
