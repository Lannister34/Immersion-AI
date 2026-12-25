export class LorebookNotFoundError extends Error {
  constructor(lorebookId: string) {
    super(`Lorebook not found: ${lorebookId}`);
    this.name = 'LorebookNotFoundError';
  }
}

export class LorebookUnreadableError extends Error {
  constructor(lorebookId: string) {
    super(`Lorebook ${lorebookId} is stored in a form that cannot be read, so it is not overwritten.`);
    this.name = 'LorebookUnreadableError';
  }
}
