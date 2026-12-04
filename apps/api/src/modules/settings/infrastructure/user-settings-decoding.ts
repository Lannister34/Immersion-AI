import { InvalidJsonTextError, parseJsonText } from '../../../platform/storage/json-text.js';
import type { UserSettingsDecodeFailureReason } from '../application/unreadable-user-settings-error.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';

export type DecodedUserSettings =
  | { readonly ok: true; readonly document: UserSettingsRecord }
  | { readonly ok: false; readonly reason: UserSettingsDecodeFailureReason };

function isRecord(value: unknown): value is UserSettingsRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decodeUserSettings(bytes: Uint8Array): DecodedUserSettings {
  let parsed: unknown;

  try {
    parsed = parseJsonText(bytes);
  } catch (error) {
    if (error instanceof InvalidJsonTextError) {
      return { ok: false, reason: error.reason };
    }

    throw error;
  }

  return isRecord(parsed) ? { ok: true, document: parsed } : { ok: false, reason: 'not_an_object' };
}
