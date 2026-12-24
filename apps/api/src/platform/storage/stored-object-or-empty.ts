import { isStoredObject } from './stored-object.js';

export function storedObjectOrEmpty(value: unknown): Record<string, unknown> {
  return isStoredObject(value) ? value : {};
}
