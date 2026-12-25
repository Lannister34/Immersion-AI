import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decodeJsonFile } from './json-file-decoding.js';

const NoteSchema = z.object({ text: z.string() });

const decode = (text: string) => decodeJsonFile(Buffer.from(text, 'utf8'), NoteSchema);

describe('decodeJsonFile', () => {
  it('answers what the schema read beside the whole content, unknown fields included', () => {
    expect(decode('{"text":"Привет","extra":{"a":1}}')).toEqual({
      content: { extra: { a: 1 }, text: 'Привет' },
      kind: 'decoded',
      stored: { text: 'Привет' },
    });
  });

  it.each([
    ['an empty file', '', 'invalid_json'],
    ['cut-off JSON', '{"text":"При', 'invalid_json'],
    ['JSON null', 'null', 'not_an_object'],
    ['a top-level array', '[{"text":"Привет"}]', 'not_an_object'],
    ['a bare string', '"Привет"', 'not_an_object'],
    ['an object the schema refuses', '{"text":7}', 'schema_mismatch'],
  ])('reports %s as damaged', (_case, text, damage) => {
    expect(decode(text)).toEqual({ damage, kind: 'damaged' });
  });

  it('reports text in a legacy code page as damaged instead of decoding it with replacement characters', () => {
    const windows1251 = Buffer.from([0x7b, 0x22, 0x74, 0x65, 0x78, 0x74, 0x22, 0x3a, 0x22, 0xcf, 0x22, 0x7d]);

    expect(decodeJsonFile(windows1251, NoteSchema)).toEqual({ damage: 'invalid_utf8', kind: 'damaged' });
  });
});
