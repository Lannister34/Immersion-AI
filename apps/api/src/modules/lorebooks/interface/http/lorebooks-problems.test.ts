import { describe, expect, it } from 'vitest';

import { LorebookNotFoundError } from '../../application/get-lorebook.js';
import { lorebooksProblems } from './lorebooks-problems.js';

describe('lorebooksProblems', () => {
  it('answers a missing lorebook with 404 lorebook_not_found in Russian, without echoing the id', () => {
    expect(lorebooksProblems.map(new LorebookNotFoundError('Хроники Севера'))).toEqual({
      statusCode: 404,
      body: { code: 'lorebook_not_found', message: 'Лорбук не найден.' },
    });
  });
});
