import type { AvatarImageFormat } from './avatar-image-format.js';

export interface CharacterAvatarStore {
  versionOf(characterId: string): Promise<number | null>;
  read(characterId: string): Promise<Buffer | null>;
  write(characterId: string, bytes: Buffer, extension: AvatarImageFormat['extension']): Promise<void>;
  delete(characterId: string): Promise<boolean>;
}
