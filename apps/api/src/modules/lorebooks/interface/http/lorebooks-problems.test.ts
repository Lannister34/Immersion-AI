import { describe, expect, it } from 'vitest';

import { LorebookNotFoundError, LorebookUnreadableError } from '../../application/lorebook-errors.js';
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
});
