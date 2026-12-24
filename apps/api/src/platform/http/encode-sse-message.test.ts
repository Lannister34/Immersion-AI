import { describe, expect, it } from 'vitest';

import { encodeSseMessage } from './encode-sse-message.js';

describe('encodeSseMessage', () => {
  it('puts the event name on its own line before the data', () => {
    expect(encodeSseMessage({ data: '{"текст":"Привет"}', event: 'chat.reply.delta' })).toBe(
      'event: chat.reply.delta\ndata: {"текст":"Привет"}\n\n',
    );
  });

  it('writes only the data when the message has no event name', () => {
    expect(encodeSseMessage({ data: '[DONE]' })).toBe('data: [DONE]\n\n');
  });

  it('frames empty data', () => {
    expect(encodeSseMessage({ data: '' })).toBe('data: \n\n');
  });

  it('keeps data with line breaks inside its own frame', () => {
    expect(encodeSseMessage({ data: 'раз\n\nevent: forged\r\nдва\rтри' })).toBe(
      'data: раз\ndata: \ndata: event: forged\ndata: два\ndata: три\n\n',
    );
  });
});
