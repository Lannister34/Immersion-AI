import { describe, expect, it } from 'vitest';

import { readImportFile } from './read-import-file';

describe('readImportFile', () => {
  it('returns the bytes of the file as they are, with its name', async () => {
    const file = new File([new Uint8Array([0xff, 0xfe, 0x7b])], 'Мыс.json', { type: 'application/json' });

    await expect(readImportFile(file)).resolves.toEqual({ contentBase64: '//57', fileName: 'Мыс.json' });
  });

  it('returns no bytes for an empty file, whose data URL browsers write without content', async () => {
    await expect(readImportFile(new File([], 'Пусто.json'))).resolves.toEqual({
      contentBase64: '',
      fileName: 'Пусто.json',
    });
  });
});
