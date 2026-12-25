import { IMAGE_UPLOAD_MAX_BYTES, type ImageMimeType } from '@immersion/contracts/fields';

import { detectImageMimeType } from './image-signatures.js';

export interface ImageUpload {
  readonly contentBase64: string;
  readonly mimeType: ImageMimeType;
}

export interface ImageUploadRefusalMessages {
  readonly empty: string;
  readonly tooLarge: string;
}

export type ImageUploadDecoding =
  | { readonly accepted: true; readonly bytes: Buffer; readonly mimeType: ImageMimeType }
  | { readonly accepted: false; readonly message: string };

export function decodeImageUpload(
  { contentBase64, mimeType }: ImageUpload,
  messages: ImageUploadRefusalMessages,
): ImageUploadDecoding {
  const bytes = Buffer.from(contentBase64, 'base64');

  if (bytes.length === 0) {
    return { accepted: false, message: messages.empty };
  }
  if (bytes.length > IMAGE_UPLOAD_MAX_BYTES) {
    return { accepted: false, message: messages.tooLarge };
  }
  if (detectImageMimeType(bytes) !== mimeType) {
    return { accepted: false, message: 'Содержимое файла не совпадает с заявленным форматом изображения.' };
  }
  return { accepted: true, bytes, mimeType };
}
