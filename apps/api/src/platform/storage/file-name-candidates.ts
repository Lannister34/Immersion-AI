import { randomUUID } from 'node:crypto';

const DEFAULT_CANDIDATE_ATTEMPTS = 8;

function randomShortSuffix(): string {
  return randomUUID().slice(0, 8);
}

export function fileNameCandidates(
  base: string,
  extension: string,
  randomSuffix: () => string = randomShortSuffix,
  attempts = DEFAULT_CANDIDATE_ATTEMPTS,
): string[] {
  const suffixed = Array.from({ length: Math.max(attempts - 1, 0) }, () => `${base}-${randomSuffix()}${extension}`);
  return [`${base}${extension}`, ...suffixed];
}
