const PROCESS_ID = '[1-9][0-9]*';
const UNIQUE_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const TEMP_NAME = new RegExp(`^\\.[^/\\\\]+\\.${PROCESS_ID}\\.${UNIQUE_ID}\\.tmp$`, 'u');

export function isAtomicWriteTempName(fileName: string): boolean {
  return TEMP_NAME.test(fileName);
}

export function atomicWriteTempName(targetBaseName: string, processId: number, uniqueId: string): string {
  const tempName = `.${targetBaseName}.${processId}.${uniqueId}.tmp`;

  if (!isAtomicWriteTempName(tempName)) {
    throw new RangeError(`Cannot build an atomic-write temporary name for "${targetBaseName}"`);
  }

  return tempName;
}
