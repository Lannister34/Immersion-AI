import type { ImageMimeType } from '@immersion/contracts/fields';

const IMAGE_FILE_TYPES = [
  { extension: '.png', mimeType: 'image/png' },
  { extension: '.jpg', mimeType: 'image/jpeg' },
  { extension: '.jpeg', mimeType: 'image/jpeg' },
  { extension: '.webp', mimeType: 'image/webp' },
] as const satisfies readonly { extension: string; mimeType: ImageMimeType }[];

export type ImageFileExtension = (typeof IMAGE_FILE_TYPES)[number]['extension'];

export const IMAGE_FILE_EXTENSIONS: readonly ImageFileExtension[] = IMAGE_FILE_TYPES.map(({ extension }) => extension);

export const NEW_IMAGE_FILE_EXTENSION: Readonly<Record<ImageMimeType, ImageFileExtension>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function imageMimeTypeOfFileName(fileName: string): ImageMimeType | null {
  const lowerCased = fileName.toLowerCase();
  return IMAGE_FILE_TYPES.find(({ extension }) => lowerCased.endsWith(extension))?.mimeType ?? null;
}
