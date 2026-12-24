import path from 'node:path';

export const CARD_FILE_EXTENSION = '.json';
const AVATAR_FILE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export function isCardFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(CARD_FILE_EXTENSION);
}

export function isAvatarFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return AVATAR_FILE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export function baseNameOf(fileName: string): string {
  return path.basename(fileName, path.extname(fileName));
}

export function avatarFileNamesOf(characterFileName: string): string[] {
  const base = baseNameOf(characterFileName);
  return AVATAR_FILE_EXTENSIONS.map((extension) => `${base}${extension}`);
}
