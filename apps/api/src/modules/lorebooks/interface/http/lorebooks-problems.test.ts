import { describe, expect, it } from 'vitest';

import {
  InvalidLorebookFileError,
  LorebookNotFoundError,
  LorebookUnreadableError,
} from '../../application/lorebook-errors.js';
import { lorebooksProblems } from './lorebooks-problems.js';

describe('lorebooksProblems', () => {
  it('answers a missing lorebook with 404 lorebook_not_found in Russian, without echoing the id', () => {
    expect(lorebooksProblems.map(new LorebookNotFoundError('Хроники Севера'))).toEqual({
      statusCode: 404,
      body: { code: 'lorebook_not_found', message: 'Лорбук не найден.' },
    });
  });
  it('answers a damaged lorebook file with 500 lorebook_unreadable in Russian, without echoing the id', () => {
    expect(lorebooksProblems.map(new LorebookUnreadableError('Хроники Севера'))).toEqual({
      statusCode: 500,
      body: {
        code: 'lorebook_unreadable',
        message: 'Файл лорбука повреждён, поэтому он не читается и не перезаписывается.',
      },
    });
  });

  it.each([
    ['empty', 'Файл пуст.'],
    ['invalid_utf8', 'Файл не в кодировке UTF-8.'],
    ['invalid_json', 'Файл не является JSON.'],
    ['not_an_object', 'Файл лорбука должен содержать JSON-объект.'],
    ['schema_mismatch', 'Файл лорбука должен содержать JSON-объект.'],
    ['too_deep', 'В файле больше 64 уровней вложенности — импорт невозможен.'],
    ['too_large', 'В библиотеке файл занял бы больше 30 МБ — импорт невозможен.'],
  ] as const)('answers an imported file refused as %s with 400 invalid_lorebook_file and the reason in Russian', (refusal, message) => {
    expect(lorebooksProblems.map(new InvalidLorebookFileError(refusal))).toEqual({
      statusCode: 400,
      body: { code: 'invalid_lorebook_file', message },
    });
  });
});
