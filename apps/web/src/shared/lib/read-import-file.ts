import { readFileAsBase64 } from './read-file-as-base64';

export interface ImportFile {
  contentBase64: string;
  fileName: string;
}

export async function readImportFile(file: File): Promise<ImportFile> {
  return { contentBase64: file.size === 0 ? '' : await readFileAsBase64(file), fileName: file.name };
}
