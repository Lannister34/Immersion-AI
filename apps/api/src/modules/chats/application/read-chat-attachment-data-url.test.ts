import { describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../../../test-support/capturing-logger.js';
import { readChatAttachmentDataUrl } from './read-chat-attachment-data-url.js';

const TEXT_BYTES = Buffer.from('Это заметка, а не картинка.', 'utf8');

function attachmentHolding(bytes: Buffer) {
  return { readAttachment: () => Promise.resolve(bytes) };
}

describe('readChatAttachmentDataUrl', () => {
  it.each([
    'заметка.txt',
    'без расширения',
  ])('leaves out and logs %s, whose type nothing names', async (attachmentId) => {
    const { lines, logger } = createCapturingLogger();

    const dataUrl = await readChatAttachmentDataUrl(
      { attachmentId, chatId: 'чат' },
      { chatAttachmentStore: attachmentHolding(TEXT_BYTES), logger },
    );

    expect(dataUrl).toBeNull();
    expect(lines).toEqual([
      expect.objectContaining({
        attachmentId,
        chatId: 'чат',
        level: 'warn',
        msg: 'Chat attachment is not a recognized image; the image is left out of the prompt',
      }),
    ]);
  });

  it('falls back to the extension when the bytes carry no image signature, and logs nothing', async () => {
    const { lines, logger } = createCapturingLogger();

    const dataUrl = await readChatAttachmentDataUrl(
      { attachmentId: 'снимок.PNG', chatId: 'чат' },
      { chatAttachmentStore: attachmentHolding(TEXT_BYTES), logger },
    );

    expect(dataUrl).toBe(`data:image/png;base64,${TEXT_BYTES.toString('base64')}`);
    expect(lines).toEqual([]);
  });
});
