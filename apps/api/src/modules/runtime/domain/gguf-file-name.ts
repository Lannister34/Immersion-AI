const GGUF_EXTENSION = /\.gguf$/i;

export function isGgufFileName(fileName: string): boolean {
  return GGUF_EXTENSION.test(fileName);
}

export function ggufFileStem(fileName: string): string {
  return fileName.replace(GGUF_EXTENSION, '');
}
