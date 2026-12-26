import { describe, expect, it } from 'vitest';

import { toChatCompletionMessages } from './to-chat-completion-messages.js';

describe('toChatCompletionMessages', () => {
  it('puts the images of a prompt message before its text, in their own order', () => {
    expect(
      toChatCompletionMessages(
        [
          { content: 'Ты — рассказчик.', role: 'system' },
          { attachmentIds: ['первая.png', 'вторая.png'], content: 'Что тут?', role: 'user' },
        ],
        new Map([
          ['вторая.png', 'data:image/png;base64,BBBB'],
          ['первая.png', 'data:image/png;base64,AAAA'],
        ]),
      ),
    ).toEqual([
      { parts: [{ text: 'Ты — рассказчик.', type: 'text' }], role: 'system' },
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,AAAA' },
          { type: 'image', url: 'data:image/png;base64,BBBB' },
          { text: 'Что тут?', type: 'text' },
        ],
        role: 'user',
      },
    ]);
  });

  it('leaves out an image that could not be read, and the whole message when nothing else is in it', () => {
    expect(
      toChatCompletionMessages(
        [
          { attachmentIds: ['пропала.png'], content: '', role: 'user' },
          { attachmentIds: ['пропала.png', 'целая.png'], content: 'Сравни.', role: 'user' },
        ],
        new Map([
          ['пропала.png', null],
          ['целая.png', 'data:image/png;base64,AAAA'],
        ]),
      ),
    ).toEqual([
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,AAAA' },
          { text: 'Сравни.', type: 'text' },
        ],
        role: 'user',
      },
    ]);
  });
});
