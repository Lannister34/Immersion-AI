import { describe, expect, it } from 'vitest';

import { toChatCompletionMessages } from './to-chat-completion-messages.js';

describe('toChatCompletionMessages', () => {
  it('puts the images of a prompt message before its text, in their own order', () => {
    expect(
      toChatCompletionMessages([
        { content: 'Ты — рассказчик.', role: 'system' },
        { content: 'Что тут?', images: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'], role: 'user' },
      ]),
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
});
