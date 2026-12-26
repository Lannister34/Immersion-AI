export class CharacterNotFoundError extends Error {
  constructor(characterId: string) {
    super(`Character not found: ${characterId}`);
    this.name = 'CharacterNotFoundError';
  }
}

export class CharacterUnreadableError extends Error {
  constructor(characterId: string) {
    super(`Character ${characterId} is stored in a form that cannot be read, so it is not overwritten.`);
    this.name = 'CharacterUnreadableError';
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
