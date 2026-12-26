import path from 'node:path';

import { IMAGE_FILE_EXTENSIONS, imageMimeTypeOfFileName } from '../../../platform/images/image-file-extensions.js';

export const CARD_FILE_EXTENSION = '.json';

export function isCardFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(CARD_FILE_EXTENSION);
}

export function isPngFileName(fileName: string): boolean {
  return imageMimeTypeOfFileName(fileName) === 'image/png';
}

export function isAvatarFileName(fileName: string): boolean {
  return imageMimeTypeOfFileName(fileName) !== null;
}

export function baseNameOf(fileName: string): string {
  return path.basename(fileName, path.extname(fileName));
}

export function avatarFileNamesOf(characterFileName: string): string[] {
  const base = baseNameOf(characterFileName);
  return IMAGE_FILE_EXTENSIONS.map((extension) => `${base}${extension}`);
}
