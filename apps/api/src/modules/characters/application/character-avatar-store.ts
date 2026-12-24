import type { AvatarImageFormat } from './avatar-image-format.js';

export interface StoredCharacterAvatar {
  readonly bytes: Buffer;
  readonly version: number;
}

export interface CharacterAvatarStore {
  versionOf(characterId: string): Promise<number | null>;
  read(characterId: string): Promise<StoredCharacterAvatar | null>;
  write(characterId: string, bytes: Buffer, extension: AvatarImageFormat['extension']): Promise<void>;
  delete(characterId: string): Promise<boolean>;
}
