import {
  BOUNDED_JSON_FILE_MAX_DEPTH,
  BOUNDED_JSON_FILE_MAX_MEGABYTES,
  type JsonFileOverrun,
} from './bounded-json-file-text.js';
import type { JsonFileDamage } from './json-file-decoding.js';

export type JsonFileImportRefusal = 'empty' | JsonFileDamage | JsonFileOverrun;

export interface JsonFileImportRefusalMessages {
  readonly wrongContent: string;
}

export function jsonFileImportRefusalMessage(
  refusal: JsonFileImportRefusal,
  { wrongContent }: JsonFileImportRefusalMessages,
): string {
  const messages: Record<JsonFileImportRefusal, string> = {
    empty: 'Файл пуст.',
    invalid_json: 'Файл не является JSON.',
    invalid_utf8: 'Файл не в кодировке UTF-8.',
    not_an_object: wrongContent,
    schema_mismatch: wrongContent,
    too_deep: `В файле больше ${BOUNDED_JSON_FILE_MAX_DEPTH} уровней вложенности — импорт невозможен.`,
    too_large: `В библиотеке файл занял бы больше ${BOUNDED_JSON_FILE_MAX_MEGABYTES} МБ — импорт невозможен.`,
  };
  return messages[refusal];
}
