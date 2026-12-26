import { describe, expect, it } from 'vitest';

import {
  BOUNDED_JSON_FILE_MAX_BYTES,
  BOUNDED_JSON_FILE_MAX_DEPTH,
  boundedJsonFileText,
} from './bounded-json-file-text.js';
import { jsonFileText } from './json-file-text.js';

const nestedLists = (depth: number): unknown => JSON.parse(`${'['.repeat(depth)}${']'.repeat(depth)}`) as unknown;
const nestedObjects = (depth: number): unknown =>
  JSON.parse(`${'{"а":'.repeat(depth - 1)}{}${'}'.repeat(depth - 1)}`) as unknown;

describe('boundedJsonFileText', () => {
  it('answers the text of the file as any other write makes it', () => {
    const payload = { name: 'Эля 🐉', пусто: [{}, [], null], quote: '"\n', tags: ['a', 7, false] };

    expect(boundedJsonFileText(payload)).toEqual({ kind: 'text', text: jsonFileText(payload) });
  });

  it.each([
    ['lists', nestedLists],
    ['objects', nestedObjects],
  ])('takes %s nested to the depth limit and refuses one level more', (_case, nested) => {
    expect(boundedJsonFileText(nested(BOUNDED_JSON_FILE_MAX_DEPTH)).kind).toBe('text');
    expect(boundedJsonFileText(nested(BOUNDED_JSON_FILE_MAX_DEPTH + 1))).toEqual({
      kind: 'overrun',
      overrun: 'too_deep',
    });
  });

  it('counts the size in the bytes of the written file, takes the limit and refuses one byte more', () => {
    const wrapperBytes = Buffer.byteLength(jsonFileText({ text: '' }), 'utf8');
    const text = 'ё'.repeat((BOUNDED_JSON_FILE_MAX_BYTES - wrapperBytes) / 2 - 1);
    const spareBytes = BOUNDED_JSON_FILE_MAX_BYTES - wrapperBytes - Buffer.byteLength(text, 'utf8');

    expect(boundedJsonFileText({ text: text + 'a'.repeat(spareBytes) }).kind).toBe('text');
    expect(boundedJsonFileText({ text: text + 'a'.repeat(spareBytes + 1) })).toEqual({
      kind: 'overrun',
      overrun: 'too_large',
    });
  });

  it('refuses many values within the depth limit whose indentation alone is over the size limit', () => {
    const wrapped = (levels: number, value: unknown): unknown => (levels === 0 ? value : [wrapped(levels - 1, value)]);
    const values = Array.from({ length: 300_000 }, () => 1);

    expect(boundedJsonFileText(wrapped(BOUNDED_JSON_FILE_MAX_DEPTH - 1, values))).toEqual({
      kind: 'overrun',
      overrun: 'too_large',
    });
  });
});
