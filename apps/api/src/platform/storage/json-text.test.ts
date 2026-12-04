import { describe, expect, it } from 'vitest';

import { MISHA_IN_CP1251, textBytes, UTF8_BYTE_ORDER_MARK } from '../../test-support/text-bytes.js';
import { InvalidJsonTextError, parseJsonText } from './json-text.js';

function reasonOf(bytes: Uint8Array): unknown {
  try {
    parseJsonText(bytes);
  } catch (error) {
    return error instanceof InvalidJsonTextError ? error.reason : error;
  }

  return null;
}

describe('parseJsonText', () => {
  it('parses UTF-8 JSON with text outside ASCII', () => {
    expect(parseJsonText(textBytes('{"userName":"Миша"}'))).toEqual({ userName: 'Миша' });
  });

  it('parses JSON that starts with a byte order mark', () => {
    expect(parseJsonText(textBytes(UTF8_BYTE_ORDER_MARK, '{"userName":"Миша"}'))).toEqual({ userName: 'Миша' });
  });

  it('strips only one byte order mark', () => {
    expect(reasonOf(textBytes(UTF8_BYTE_ORDER_MARK, UTF8_BYTE_ORDER_MARK, '{}'))).toBe('invalid_json');
  });

  it('rejects bytes that are not valid UTF-8 instead of replacing them', () => {
    const cp1251Document = textBytes('{"userName":"', MISHA_IN_CP1251, '"}');

    expect(reasonOf(cp1251Document)).toBe('invalid_utf8');
  });

  it('rejects malformed JSON', () => {
    expect(reasonOf(textBytes('{ "userName": "Миша", "trunc'))).toBe('invalid_json');
  });

  it.each([
    ['an empty text', ''],
    ['whitespace only', ' \r\n'],
  ])('rejects %s as malformed JSON', (_label, text) => {
    expect(reasonOf(textBytes(text))).toBe('invalid_json');
  });

  it('keeps the parser error as the cause', () => {
    try {
      parseJsonText(textBytes('{'));
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidJsonTextError);
      expect((error as InvalidJsonTextError).cause).toBeInstanceOf(SyntaxError);
      return;
    }

    expect.unreachable('parseJsonText accepted "{"');
  });
});
