import type { ImageFileExtension } from '../../../platform/images/image-file-extensions.js';

export interface StoredCharacterAvatar {
  readonly bytes: Buffer;
  readonly version: number;
}

export interface CharacterAvatarStore {
  versionOf(characterId: string): Promise<number | null>;
  read(characterId: string): Promise<StoredCharacterAvatar | null>;
  write(characterId: string, bytes: Buffer, extension: ImageFileExtension): Promise<void>;
  delete(characterId: string): Promise<boolean>;
}
