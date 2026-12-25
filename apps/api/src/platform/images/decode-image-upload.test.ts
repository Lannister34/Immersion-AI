import { IMAGE_UPLOAD_MAX_BYTES } from '@immersion/contracts/fields';
import { describe, expect, it } from 'vitest';

import { buildPng } from '../../test-support/png-image.js';
import { decodeImageUpload } from './decode-image-upload.js';

const MESSAGES = { empty: 'Пусто.', tooLarge: 'Слишком большой.' };
const MISMATCH = 'Содержимое файла не совпадает с заявленным форматом изображения.';

function pngOfSize(byteLength: number): string {
  return Buffer.concat([buildPng(), Buffer.alloc(byteLength - buildPng().length)]).toString('base64');
}

describe('decodeImageUpload', () => {
  it('returns the bytes and the type of an image that is what it claims to be', () => {
    expect(
      decodeImageUpload({ contentBase64: buildPng().toString('base64'), mimeType: 'image/png' }, MESSAGES),
    ).toEqual({ accepted: true, bytes: buildPng(), mimeType: 'image/png' });
  });

  it.each([
    ['a PNG declared as JPEG', buildPng()],
    ['bytes of no image', Buffer.from('не картинка', 'utf8')],
  ])('refuses %s', (_label, bytes) => {
    expect(decodeImageUpload({ contentBase64: bytes.toString('base64'), mimeType: 'image/jpeg' }, MESSAGES)).toEqual({
      accepted: false,
      message: MISMATCH,
    });
  });

  it('accepts an image at the upload limit and refuses one byte more with the message of its caller', () => {
    expect(
      decodeImageUpload({ contentBase64: pngOfSize(IMAGE_UPLOAD_MAX_BYTES), mimeType: 'image/png' }, MESSAGES).accepted,
    ).toBe(true);
    expect(
      decodeImageUpload({ contentBase64: pngOfSize(IMAGE_UPLOAD_MAX_BYTES + 1), mimeType: 'image/png' }, MESSAGES),
    ).toEqual({ accepted: false, message: MESSAGES.tooLarge });
  });

  it.each([
    '',
    '====',
    '!?',
  ])('refuses %j, which decodes to no bytes, with the message of its caller', (contentBase64) => {
    expect(decodeImageUpload({ contentBase64, mimeType: 'image/png' }, MESSAGES)).toEqual({
      accepted: false,
      message: MESSAGES.empty,
    });
  });
});
