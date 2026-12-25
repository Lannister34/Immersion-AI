import { IMAGE_UPLOAD_MAX_BYTES } from '@immersion/contracts/fields';
import { describe, expect, it } from 'vitest';

import { findImageUploadRefusal } from './image-upload-refusal';

const OPTIONS = { tooLargeMessage: 'Слишком большой файл.' };

describe('findImageUploadRefusal', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('takes a %s file at the upload limit', (type) => {
    expect(findImageUploadRefusal({ size: IMAGE_UPLOAD_MAX_BYTES, type }, OPTIONS)).toBeNull();
  });

  it.each(['image/gif', 'image/svg+xml', 'text/plain', ''])('refuses a file of type %j', (type) => {
    expect(findImageUploadRefusal({ size: 4, type }, OPTIONS)).toBe('Поддерживаются только PNG, JPEG и WebP.');
  });

  it('refuses a file one byte over the upload limit with the message of its caller', () => {
    expect(findImageUploadRefusal({ size: IMAGE_UPLOAD_MAX_BYTES + 1, type: 'image/png' }, OPTIONS)).toBe(
      OPTIONS.tooLargeMessage,
    );
  });
});
