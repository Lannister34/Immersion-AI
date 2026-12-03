export class LibraryPromptNotFoundError extends Error {
  constructor(promptId: string) {
    super(`Library prompt not found: ${promptId}`);
    this.name = 'LibraryPromptNotFoundError';
  }
}

export class LibraryPromptConflictError extends Error {
  constructor(promptId: string, expectedRevision: string, currentRevision: string) {
    super(`Library prompt ${promptId} is at revision ${currentRevision}, not ${expectedRevision}.`);
    this.name = 'LibraryPromptConflictError';
  }
}

export class LibraryPromptReadOnlyError extends Error {
  constructor(promptId: string) {
    super(`Library prompt ${promptId} is built in and cannot be changed or deleted.`);
    this.name = 'LibraryPromptReadOnlyError';
  }
}

export class LibraryPromptUnreadableError extends Error {
  constructor(promptId: string) {
    super(`Library prompt ${promptId} is stored in a form that cannot be read, so it is not overwritten.`);
    this.name = 'LibraryPromptUnreadableError';
  }
}
