import { LIBRARY_IMPORT_MAX_BYTES, LIBRARY_IMPORT_MAX_WHOLE_MEGABYTES } from '@immersion/contracts/fields';

export function findLibraryImportRefusal(file: Pick<File, 'size'>): string | null {
  return file.size > LIBRARY_IMPORT_MAX_BYTES
    ? `Файл больше ${LIBRARY_IMPORT_MAX_WHOLE_MEGABYTES} МБ — импорт невозможен.`
    : null;
}
