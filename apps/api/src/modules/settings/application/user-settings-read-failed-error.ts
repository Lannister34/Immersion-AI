export interface UserSettingsReadFailedErrorOptions {
  readonly filePath: string;
  readonly errnoCode: string | null;
  readonly cause: unknown;
}

export class UserSettingsReadFailedError extends Error {
  readonly filePath: string;
  readonly errnoCode: string | null;

  constructor({ filePath, errnoCode, cause }: UserSettingsReadFailedErrorOptions) {
    super(`The settings file could not be read from disk (${errnoCode ?? 'unknown error'}); the write was refused.`, {
      cause,
    });
    this.name = 'UserSettingsReadFailedError';
    this.filePath = filePath;
    this.errnoCode = errnoCode;
  }
}
