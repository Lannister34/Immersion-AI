export function errnoCodeOf(error: unknown): string | null {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;
}

export function isErrnoCode(error: unknown, code: string): boolean {
  return errnoCodeOf(error) === code;
}
