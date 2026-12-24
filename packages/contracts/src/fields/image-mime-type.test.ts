import { describe, expect, it } from 'vitest';

import { UploadCharacterAvatarCommandSchema } from '../characters/index.js';
import { UploadChatAttachmentCommandSchema } from '../chats/index.js';
import { ImageMimeTypeSchema } from './image-mime-type.js';

const UPLOAD_COMMANDS = [
  { command: 'an avatar', schema: UploadCharacterAvatarCommandSchema },
  { command: 'a chat attachment', schema: UploadChatAttachmentCommandSchema },
];

describe('ImageMimeTypeSchema', () => {
  it('names PNG, JPEG and WebP', () => {
    expect(ImageMimeTypeSchema.options).toEqual(['image/png', 'image/jpeg', 'image/webp']);
  });

  it.each(UPLOAD_COMMANDS)('bounds the declared type of $command upload', ({ schema }) => {
    for (const mimeType of ImageMimeTypeSchema.options) {
      expect(schema.safeParse({ contentBase64: 'QUFB', mimeType }).success).toBe(true);
    }
    for (const mimeType of ['image/gif', 'image/svg+xml', 'IMAGE/PNG', '']) {
      expect(schema.safeParse({ contentBase64: 'QUFB', mimeType }).success).toBe(false);
    }
  });
});
