import { beforeEach, describe, expect, it } from 'vitest';

import {
  OpenAiChatCompletionChunkFixtureSchema,
  OpenAiErrorFixtureSchema,
} from '../../../../test-support/openai-response-fixture-schemas.js';
import { openAiChatStream } from '../../../../test-support/provider-responses.js';
import { createServerSentEventDataDecoder } from '../../../../test-support/server-sent-event-data.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6016';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;

function dataLinesOf(body: string): string[] {
  const decoder = createServerSentEventDataDecoder();
  const lines = decoder.push(body);
  decoder.end();

  return lines;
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
});
