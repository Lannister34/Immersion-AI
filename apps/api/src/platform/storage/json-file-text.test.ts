import { describe, expect, it } from 'vitest';

import { jsonFileText } from './json-file-text.js';

describe('jsonFileText', () => {
  it('indents by two spaces, keeps text outside ASCII as is and ends with a newline', () => {
    expect(jsonFileText({ name: 'Эля 🐉', tags: ['a'] })).toBe(
      '{\n  "name": "Эля 🐉",\n  "tags": [\n    "a"\n  ]\n}\n',
    );
  });
});
