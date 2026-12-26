import { LIBRARY_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';
import { describe, expect, it } from 'vitest';

import { findLibraryImportRefusal } from './library-import-refusal';

describe('findLibraryImportRefusal', () => {
  it('takes a file at the import limit, and an empty one, which the API answers for', () => {
    expect(findLibraryImportRefusal({ size: LIBRARY_IMPORT_MAX_BYTES })).toBeNull();
    expect(findLibraryImportRefusal({ size: 0 })).toBeNull();
  });

  it('refuses a file one byte over the import limit', () => {
    expect(findLibraryImportRefusal({ size: LIBRARY_IMPORT_MAX_BYTES + 1 })).toBe(
      'Файл больше 7 МБ — импорт невозможен.',
    );
  });
});
