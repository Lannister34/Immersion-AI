import { describe, expect, it } from 'vitest';

import { withoutUrlLogin } from './without-url-login.js';

describe('withoutUrlLogin', () => {
  it.each([
    [
      'a login and a password',
      'http://writer:hunter2@127.0.0.1:6001/v1/models?all=1',
      'http://127.0.0.1:6001/v1/models?all=1',
    ],
    ['a login alone', 'https://writer@proxy.example/v1', 'https://proxy.example/v1'],
    ['a password alone', 'https://:hunter2@proxy.example/v1', 'https://proxy.example/v1'],
    ['a password holding @ and Cyrillic', 'https://w:п@роль@proxy.example/v1', 'https://proxy.example/v1'],
    ['neither', 'https://proxy.example/@writer:5/v1', 'https://proxy.example/@writer:5/v1'],
  ])('drops %s and keeps the rest of the address', (_label, url, shown) => {
    expect(withoutUrlLogin(url)).toBe(shown);
  });
});
