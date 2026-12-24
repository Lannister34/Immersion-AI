export class CharacterNotFoundError extends Error {
  constructor(characterId: string) {
    super(`Character not found: ${characterId}`);
    this.name = 'CharacterNotFoundError';
  }
}

export class CharacterAvatarNotFoundError extends Error {
  constructor(characterId: string) {
    super(`Character has no avatar: ${characterId}`);
    this.name = 'CharacterAvatarNotFoundError';
  }
}

export class InvalidAvatarImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAvatarImageError';
  }
}
