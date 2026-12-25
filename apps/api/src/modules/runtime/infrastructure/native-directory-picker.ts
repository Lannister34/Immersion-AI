import {
  CommandNotFoundError,
  type CommandResult,
  type CommandRunner,
} from '../../../platform/process/command-runner.js';
import type { DirectoryPicker } from '../application/directory-picker.js';
import { DirectoryPickerFailedError, PathPickerUnsupportedError } from '../application/runtime-errors.js';
import { buildPickerInvocation, type PickerInvocation } from './directory-picker-invocation.js';
import { classifyPickerOutcome } from './directory-picker-outcome.js';

const PICKER_TIMEOUT_MS = 5 * 60 * 1000;

export interface NativeDirectoryPickerDependencies {
  readonly commandRunner: CommandRunner;
  readonly platform: NodeJS.Platform;
}

function describeRunFailure(error: unknown): string {
  const isKilledByTimeout = error instanceof Error && 'killed' in error && error.killed === true;

  return isKilledByTimeout
    ? `was closed after ${PICKER_TIMEOUT_MS / 1000} s without an answer`
    : 'did not run to completion';
}

async function runPicker(
  commandRunner: CommandRunner,
  { args, command, input }: PickerInvocation,
  signal: AbortSignal,
): Promise<CommandResult> {
  try {
    return await commandRunner(command, args, { input, signal, timeoutMs: PICKER_TIMEOUT_MS });
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    throw error instanceof CommandNotFoundError
      ? new PathPickerUnsupportedError()
      : new DirectoryPickerFailedError(`${command} ${describeRunFailure(error)}`, { cause: error });
  }
}

export function createNativeDirectoryPicker({
  commandRunner,
  platform,
}: NativeDirectoryPickerDependencies): DirectoryPicker {
  return {
    async pick(initialPath, { signal }) {
      const invocation = buildPickerInvocation(platform, initialPath);
      const outcome = classifyPickerOutcome(invocation.command, await runPicker(commandRunner, invocation, signal));

      switch (outcome.kind) {
        case 'picked':
          return outcome.path;
        case 'cancelled':
          return null;
        case 'unsupported':
          throw new PathPickerUnsupportedError();
        case 'failed':
          throw new DirectoryPickerFailedError(`${invocation.command} ${outcome.detail}`);
      }
    },
  };
}
