import { IMAGE_UPLOAD_MAX_BYTES, ImageMimeTypeSchema } from '@immersion/contracts/fields';

export interface ImageUploadRefusalOptions {
  tooLargeMessage: string;
}

export function findImageUploadRefusal(
  file: Pick<File, 'size' | 'type'>,
  { tooLargeMessage }: ImageUploadRefusalOptions,
): string | null {
  if (!ImageMimeTypeSchema.safeParse(file.type).success) {
    return 'Поддерживаются только PNG, JPEG и WebP.';
  }

  return file.size > IMAGE_UPLOAD_MAX_BYTES ? tooLargeMessage : null;
}
