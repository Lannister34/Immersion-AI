import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseHttpUrl } from './parse-http-url';

describe('parseHttpUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses http and https addresses, a Cyrillic host included', () => {
    expect(parseHttpUrl('http://127.0.0.1:5001')?.origin).toBe('http://127.0.0.1:5001');
    expect(parseHttpUrl('https://пример.рф/v1')?.pathname).toBe('/v1');
  });

  it.each([
    '',
    '127.0.0.1:5001',
    'localhost:5001',
    'ftp://127.0.0.1',
    'C:\\Модели',
    'http://',
  ])('refuses "%s"', (text) => {
    expect(parseHttpUrl(text)).toBeNull();
  });

  it('works in a browser without URL.canParse, such as Chrome before 120 or Safari before 17', () => {
    class UrlWithoutCanParse extends URL {}
    Object.defineProperty(UrlWithoutCanParse, 'canParse', { value: undefined });
    vi.stubGlobal('URL', UrlWithoutCanParse);

    expect(parseHttpUrl('http://127.0.0.1:5001')?.port).toBe('5001');
    expect(parseHttpUrl('not a url')).toBeNull();
  });
});
