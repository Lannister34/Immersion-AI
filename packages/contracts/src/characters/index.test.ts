import { describe, expect, it } from 'vitest';

import { base64LengthFor } from '../fields/base64-length.js';
import { IMAGE_UPLOAD_MAX_BYTES } from '../fields/upload-limits.js';
import { CharacterAvatarQuerySchema, characterAvatarUrl, UploadCharacterAvatarCommandSchema } from './index.js';

describe('CharacterAvatarQuerySchema', () => {
  it('reads back the version the avatar URL carries', () => {
    const { searchParams } = new URL(characterAvatarUrl('Ирис.json', 1_793_527_200_123), 'http://localhost');

    expect(CharacterAvatarQuerySchema.parse(Object.fromEntries(searchParams))).toEqual({ v: '1793527200123' });
  });

  it('allows no version', () => {
    expect(CharacterAvatarQuerySchema.parse({})).toEqual({});
  });

  it.each(['', '-1', '1.5', '1e3', ' 1', '1\n', '١'])('refuses %j as a version', (v) => {
    expect(CharacterAvatarQuerySchema.safeParse({ v }).success).toBe(false);
  });

  it('refuses a version given twice', () => {
    expect(CharacterAvatarQuerySchema.safeParse({ v: ['1', '2'] }).success).toBe(false);
  });
});

describe('UploadCharacterAvatarCommandSchema', () => {
  it('accepts base64 as long as the image upload limit encodes to, and refuses one block more', () => {
    const capLength = base64LengthFor(IMAGE_UPLOAD_MAX_BYTES);

    expect(
      UploadCharacterAvatarCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength), mimeType: 'image/png' })
        .success,
    ).toBe(true);
    expect(
      UploadCharacterAvatarCommandSchema.safeParse({ contentBase64: 'A'.repeat(capLength + 4), mimeType: 'image/png' })
        .success,
    ).toBe(false);
  });
});
