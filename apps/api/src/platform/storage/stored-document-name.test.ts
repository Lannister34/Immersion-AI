import { describe, expect, it } from 'vitest';

import { storedDocumentName } from './stored-document-name.js';

describe('storedDocumentName', () => {
  it('is the stored name as written', () => {
    expect(storedDocumentName('Порт.json', ' Гавань ')).toBe(' Гавань ');
  });

  it.each([undefined, null, 7, '', ' \n'])('is the file name without its extension when %j is stored', (name) => {
    expect(storedDocumentName('Порт v1.2.JSON', name)).toBe('Порт v1.2');
  });
});
