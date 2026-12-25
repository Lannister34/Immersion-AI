import {
  CommandNotFoundError,
  type CommandResult,
  type CommandRunner,
} from '../../../platform/process/command-runner.js';
import type { DirectoryPicker } from '../application/directory-picker.js';
import { PathPickerUnsupportedError } from '../application/runtime-errors.js';
import { buildPickerInvocation, type PickerInvocation } from './directory-picker-invocation.js';
import { classifyPickerFailure, isCancelOutput } from './directory-picker-outcome.js';

const PICKER_TIMEOUT_MS = 5 * 60 * 1000;

export interface NativeDirectoryPickerDependencies {
  readonly commandRunner: CommandRunner;
  readonly platform: NodeJS.Platform;
}

async function runPicker(
  commandRunner: CommandRunner,
  { args, command, input }: PickerInvocation,
  signal: AbortSignal,
): Promise<CommandResult> {
  try {
    return await commandRunner(command, args, { input, signal, timeoutMs: PICKER_TIMEOUT_MS });
  } catch (error) {
    throw error instanceof CommandNotFoundError ? new PathPickerUnsupportedError() : error;
  }
}

export function createNativeDirectoryPicker({
  commandRunner,
  platform,
}: NativeDirectoryPickerDependencies): DirectoryPicker {
  return {
    async pick(initialPath, { signal }) {
      const invocation = buildPickerInvocation(platform, initialPath);
      const result = await runPicker(commandRunner, invocation, signal);

      if (result.exitCode !== 0) {
        const verdict = classifyPickerFailure(invocation.command, result);

        if (verdict === 'cancel') {
          return null;
        }

        throw verdict === 'unsupported'
          ? new PathPickerUnsupportedError()
          : new Error(`Directory picker ${invocation.command} exited with code ${result.exitCode}: ${result.stderr}`);
      }

      if (isCancelOutput(invocation.command, result.stdout)) {
        return null;
      }

      const picked = result.stdout.trim();

      if (!picked) {
        throw new Error('Directory picker exited without printing a path.');
      }

      return picked;
    },
  };
}
