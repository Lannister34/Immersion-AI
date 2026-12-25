import { type ImageMimeType, ImageMimeTypeSchema } from '@immersion/contracts/fields';

import { readFileAsBase64 } from './read-file-as-base64';

export interface ImageUpload {
  contentBase64: string;
  mimeType: ImageMimeType;
}

export async function readImageUpload(file: File): Promise<ImageUpload> {
  const mimeType = ImageMimeTypeSchema.parse(file.type);

  return { contentBase64: await readFileAsBase64(file), mimeType };
}
