import type { InvalidJsonTextReason } from '../../../platform/storage/json-text.js';

export type UserSettingsDecodeFailureReason = InvalidJsonTextReason | 'not_an_object';

export interface UnreadableUserSettingsErrorOptions {
  readonly filePath: string;
  readonly reason: UserSettingsDecodeFailureReason;
}

export class UnreadableUserSettingsError extends Error {
  readonly filePath: string;
  readonly reason: UserSettingsDecodeFailureReason;

  constructor({ filePath, reason }: UnreadableUserSettingsErrorOptions) {
    super(`The settings file does not decode as a JSON object (${reason}); the write was refused.`);
    this.name = 'UnreadableUserSettingsError';
    this.filePath = filePath;
    this.reason = reason;
  }
}
