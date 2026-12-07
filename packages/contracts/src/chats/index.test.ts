import { describe, expect, it } from 'vitest';

import { base64LengthFor } from '../fields/base64-length.js';
import { CHAT_IMPORT_MAX_BYTES, IMAGE_UPLOAD_MAX_BYTES } from '../fields/upload-limits.js';
import {
  ChatGenerationSettingsDtoSchema,
  ImportChatCommandSchema,
  UpdateChatGenerationSettingsCommandSchema,
  UpdateChatWorldNotesCommandSchema,
  UploadChatAttachmentCommandSchema,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from './index.js';

describe('chat upload caps', () => {
  it('accepts an attachment as long as the image upload limit encodes to, and refuses one block more', () => {
    const capLength = base64LengthFor(IMAGE_UPLOAD_MAX_BYTES);

    expect(
      UploadChatAttachmentCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength), mimeType: 'image/png' })
        .success,
    ).toBe(true);
    expect(
      UploadChatAttachmentCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength + 4), mimeType: 'image/png' })
        .success,
    ).toBe(false);
  });

  it('accepts an import as long as the chat import limit encodes to, and refuses one block more', () => {
    const capLength = base64LengthFor(CHAT_IMPORT_MAX_BYTES);

    expect(ImportChatCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength) }).success).toBe(true);
    expect(ImportChatCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength + 4) }).success).toBe(false);
  });
});

describe('world notes caps', () => {
  it('accepts non-ASCII notes at both caps and refuses one unit more in either part', () => {
    const atCap = {
      expectedRevision: 0,
      pinned: 'ё'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH),
      text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
    };

    expect(UpdateChatWorldNotesCommandSchema.safeParse(atCap).success).toBe(true);
    expect(UpdateChatWorldNotesCommandSchema.safeParse({ ...atCap, text: `${atCap.text}Ж` }).success).toBe(false);
    expect(UpdateChatWorldNotesCommandSchema.safeParse({ ...atCap, pinned: `${atCap.pinned}ё` }).success).toBe(false);
  });

  it('requires the revision the edit started from', () => {
    expect(UpdateChatWorldNotesCommandSchema.safeParse({ pinned: '', text: '' }).success).toBe(false);
    expect(UpdateChatWorldNotesCommandSchema.safeParse({ expectedRevision: -1, pinned: '', text: '' }).success).toBe(
      false,
    );
  });
});

describe('chat generation settings text caps', () => {
  const settings = {
    additionalInstructions: null,
    samplerPresetId: null,
    sampling: {
      contextTrimStrategy: null,
      maxContextLength: null,
      maxTokens: null,
      minP: null,
      presencePenalty: null,
      repeatPenalty: null,
      repeatPenaltyRange: null,
      temperature: null,
      topK: null,
      topP: null,
    },
    systemPrompt: null,
    systemPromptOrigin: null,
  };

  it.each([
    'additionalInstructions',
    'systemPrompt',
  ])('caps %s at 20,000 characters in the update command but not in the response', (field) => {
    const atCap = { ...settings, [field]: 'Ж'.repeat(20_000) };
    const overCap = { ...settings, [field]: 'Ж'.repeat(20_001) };

    expect(UpdateChatGenerationSettingsCommandSchema.safeParse(atCap).success).toBe(true);
    expect(UpdateChatGenerationSettingsCommandSchema.safeParse(overCap).success).toBe(false);
    expect(ChatGenerationSettingsDtoSchema.safeParse(overCap).success).toBe(true);
  });
});
