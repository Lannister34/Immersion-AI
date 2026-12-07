import { hasErrnoCode } from '../errno.js';

export const RENAME_RETRY_DELAYS_MS: readonly number[] = [50, 100, 200, 400, 800];

const TRANSIENT_WINDOWS_LOCK_CODES = ['EPERM', 'EACCES', 'EBUSY'] as const;

export interface RenameRetryDependencies {
  readonly platform: NodeJS.Platform;
  readonly rename: (from: string, to: string) => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
}

export type RenameDependencies = Pick<RenameRetryDependencies, 'platform' | 'rename'>;

export class RenameStillLockedError extends Error {
  readonly from: string;
  readonly to: string;
  readonly attempts: number;

  constructor(from: string, to: string, attempts: number, cause: unknown) {
    super(`Could not rename ${from} over ${to}: all ${attempts} attempts failed with EPERM, EACCES or EBUSY.`, {
      cause,
    });
    this.name = 'RenameStillLockedError';
    this.from = from;
    this.to = to;
    this.attempts = attempts;
  }
}

function isTransientLock(error: unknown, platform: NodeJS.Platform): boolean {
  return platform === 'win32' && TRANSIENT_WINDOWS_LOCK_CODES.some((code) => hasErrnoCode(error, code));
}

export async function renameWithTransientLockRetry(
  from: string,
  to: string,
  dependencies: RenameRetryDependencies,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await dependencies.rename(from, to);
      return;
    } catch (error) {
      if (!isTransientLock(error, dependencies.platform)) {
        throw error;
      }

      const delay = RENAME_RETRY_DELAYS_MS[attempt];

      if (delay === undefined) {
        throw new RenameStillLockedError(from, to, attempt + 1, error);
      }

      await dependencies.wait(delay);
    }
  }
}

export async function renameRefusingTransientLock(
  from: string,
  to: string,
  dependencies: RenameDependencies,
): Promise<void> {
  try {
    await dependencies.rename(from, to);
  } catch (error) {
    if (isTransientLock(error, dependencies.platform)) {
      throw new RenameStillLockedError(from, to, 1, error);
    }

    throw error;
  }
}
