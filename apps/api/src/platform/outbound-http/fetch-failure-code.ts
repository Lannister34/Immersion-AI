import { errnoCodeOf } from '../errno.js';

const SHOWABLE_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/u;

export function fetchFailureCodeOf(error: unknown): string | null {
  const code = error instanceof Error ? errnoCodeOf(error.cause) : null;

  return code !== null && SHOWABLE_CODE_PATTERN.test(code) ? code : null;
}
