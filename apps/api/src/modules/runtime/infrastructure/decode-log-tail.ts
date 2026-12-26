export interface LogTailOptions {
  readonly maxLines: number;
  readonly startsMidFile: boolean;
}

function isInsideCharacter(byte: number): boolean {
  return (byte & 0b1100_0000) === 0b1000_0000;
}

function dropCutCharacter(bytes: Uint8Array): Uint8Array {
  const firstWhole = bytes.findIndex((byte) => !isInsideCharacter(byte));

  return firstWhole === -1 ? bytes : bytes.subarray(firstWhole);
}

function lastOverwrittenText(line: string): string {
  return line.split('\r').findLast((text) => text.length > 0) ?? '';
}

function isPrinted(line: string): boolean {
  return line.length > 0;
}

export function decodeLogTail(bytes: Uint8Array, { maxLines, startsMidFile }: LogTailOptions): string[] {
  const text = new TextDecoder('utf-8').decode(startsMidFile ? dropCutCharacter(bytes) : bytes, { stream: true });
  const lines = text.split('\n').map(lastOverwrittenText);
  const wholeLines = (startsMidFile ? lines.slice(1) : lines).filter(isPrinted);

  return (wholeLines.length > 0 ? wholeLines : lines.filter(isPrinted)).slice(-maxLines);
}
