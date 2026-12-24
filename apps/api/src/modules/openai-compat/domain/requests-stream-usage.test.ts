import { describe, expect, it } from 'vitest';

import { OpenAiChatCompletionRequestSchema } from './openai-chat-completion-request-schema.js';
import { requestsStreamUsage } from './requests-stream-usage.js';

function requestWith(fields: Record<string, unknown>) {
  return OpenAiChatCompletionRequestSchema.parse({ messages: [{ content: 'Привет.', role: 'user' }], ...fields });
}

describe('requestsStreamUsage', () => {
  it('is true when stream_options asks for include_usage, whatever else it holds', () => {
    expect(
      requestsStreamUsage(requestWith({ stream_options: { include_obfuscation: false, include_usage: true } })),
    ).toBe(true);
  });

  it.each([
    [undefined],
    [null],
    ['include_usage'],
    [{}],
    [{ include_usage: false }],
    [{ include_usage: 'true' }],
  ])('is false for stream_options %j, which is accepted all the same', (streamOptions) => {
    expect(requestsStreamUsage(requestWith({ stream_options: streamOptions }))).toBe(false);
  });
});
