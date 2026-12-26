import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/deferred.js';
import type { ChatReplyPromptMessage } from '../../prompting/index.js';
import { attachPromptImages } from './attach-prompt-images.js';

const CHAT_ID = 'чат';

function imageTurn(content: string, ...attachmentIds: string[]): ChatReplyPromptMessage {
  return { attachmentIds, content, role: 'user' };
}

function createImageReads(missing: readonly string[] = []) {
  const reads: string[] = [];

  return {
    chats: {
      readChatAttachmentDataUrl: (chatId: string, attachmentId: string): Promise<string | null> => {
        reads.push(`${chatId}/${attachmentId}`);

        return Promise.resolve(missing.includes(attachmentId) ? null : `data:image/png;base64,${attachmentId}`);
      },
    },
    reads,
  };
}

describe('attachPromptImages', () => {
  it('reads each image the messages name once and puts it on every message that names it', async () => {
    const { chats, reads } = createImageReads();

    const messages = await attachPromptImages(
      CHAT_ID,
      [
        { content: 'Ты — рассказчик.', role: 'system' },
        imageTurn('Что тут?', 'a.png', 'b.png'),
        imageTurn('А теперь?', 'b.png'),
      ],
      chats,
    );

    expect(reads).toEqual(['чат/a.png', 'чат/b.png']);
    expect(messages).toEqual([
      { parts: [{ text: 'Ты — рассказчик.', type: 'text' }], role: 'system' },
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,a.png' },
          { type: 'image', url: 'data:image/png;base64,b.png' },
          { text: 'Что тут?', type: 'text' },
        ],
        role: 'user',
      },
      {
        parts: [
          { type: 'image', url: 'data:image/png;base64,b.png' },
          { text: 'А теперь?', type: 'text' },
        ],
        role: 'user',
      },
    ]);
  });

  it('leaves out an image whose file is missing and a message that held nothing else', async () => {
    const { chats } = createImageReads(['lost.png']);

    const messages = await attachPromptImages(
      CHAT_ID,
      [imageTurn('', 'lost.png'), imageTurn('Что тут?', 'lost.png')],
      chats,
    );

    expect(messages).toEqual([{ parts: [{ text: 'Что тут?', type: 'text' }], role: 'user' }]);
  });

  it('never reads more than four images at once', async () => {
    const held = createDeferred();
    let open = 0;
    let mostOpen = 0;
    const chats = {
      readChatAttachmentDataUrl: async (): Promise<string | null> => {
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        await held.promise;
        open -= 1;

        return 'data:image/png;base64,AAAA';
      },
    };

    const attached = attachPromptImages(CHAT_ID, [imageTurn('', '1', '2', '3', '4', '5', '6')], chats);
    expect(open).toBe(4);
    held.resolve();

    expect((await attached)[0]?.parts.filter((part) => part.type === 'image')).toHaveLength(6);
    expect(mostOpen).toBe(4);
  });

  it('rejects when the job is aborted during the last read', async () => {
    const controller = new AbortController();
    const chats = {
      readChatAttachmentDataUrl: (): Promise<string | null> => {
        controller.abort();

        return Promise.resolve('data:image/png;base64,AAAA');
      },
    };

    await expect(
      attachPromptImages(CHAT_ID, [imageTurn('Что тут?', 'a.png')], chats, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
