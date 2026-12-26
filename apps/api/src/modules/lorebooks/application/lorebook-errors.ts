import type { JsonFileImportRefusal } from '../../../platform/storage/json-file-import-refusal.js';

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

export class InvalidLorebookFileError extends Error {
  constructor(readonly refusal: JsonFileImportRefusal) {
    super(`The imported file is not a lorebook: ${refusal}.`);
    this.name = 'InvalidLorebookFileError';
  }
}
