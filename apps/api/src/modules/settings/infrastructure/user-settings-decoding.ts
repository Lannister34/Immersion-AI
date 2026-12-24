import { InvalidJsonTextError, parseJsonText } from '../../../platform/storage/json-text.js';
import { isStoredObject } from '../../../platform/storage/stored-object.js';
import type { UserSettingsDecodeFailureReason } from '../application/unreadable-user-settings-error.js';
import type { UserSettingsRecord } from '../application/user-settings-document.js';

export type DecodedUserSettings =
  | { readonly ok: true; readonly document: UserSettingsRecord }
  | { readonly ok: false; readonly reason: UserSettingsDecodeFailureReason };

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

  return isStoredObject(parsed) ? { ok: true, document: parsed } : { ok: false, reason: 'not_an_object' };
}
