import type { CommandResult } from '../../../platform/process/command-runner.js';
import { WindowsPickerResultSchema } from './windows-picker-result-schema.js';

export type PickerTool = 'osascript' | 'powershell' | 'zenity';

export type PickerOutcome =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly detail: string }
  | { readonly kind: 'picked'; readonly path: string }
  | { readonly kind: 'unsupported' };

const CANCELLED: PickerOutcome = { kind: 'cancelled' };
const UNSUPPORTED: PickerOutcome = { kind: 'unsupported' };

const APPLESCRIPT_USER_CANCELED = /\(-128\)\s*$/u;
const GTK_DISPLAY_UNAVAILABLE = [/cannot open display/u, /Failed to open display/u];

function failedExit({ exitCode, stderr }: CommandResult): PickerOutcome {
  return { detail: `exited with code ${exitCode}: ${stderr.trim()}`, kind: 'failed' };
}

function printedPath(stdout: string): PickerOutcome {
  const path = stdout.trim();

  return path ? { kind: 'picked', path } : { detail: 'exited without printing a path', kind: 'failed' };
}

function parseLastLine(stdout: string): unknown {
  try {
    return JSON.parse(stdout.trimEnd().split('\n').at(-1) ?? '');
  } catch {
    return undefined;
  }
}

function printedResultLine(stdout: string): PickerOutcome {
  const result = WindowsPickerResultSchema.safeParse(parseLastLine(stdout));

  if (!result.success) {
    return { detail: 'exited without printing its result line', kind: 'failed' };
  }

  return result.data.path === null ? CANCELLED : { kind: 'picked', path: result.data.path };
}

const classifyByTool: Record<PickerTool, (result: CommandResult) => PickerOutcome> = {
  osascript: (result) => {
    if (result.exitCode === 0) {
      return printedPath(result.stdout);
    }

    return result.exitCode === 1 && APPLESCRIPT_USER_CANCELED.test(result.stderr) ? CANCELLED : failedExit(result);
  },
  powershell: (result) => (result.exitCode === 0 ? printedResultLine(result.stdout) : failedExit(result)),
  zenity: (result) => {
    if (result.exitCode === 0) {
      return printedPath(result.stdout);
    }

    if (GTK_DISPLAY_UNAVAILABLE.some((pattern) => pattern.test(result.stderr))) {
      return UNSUPPORTED;
    }

    return result.exitCode === 1 ? CANCELLED : failedExit(result);
  },
};

export function classifyPickerOutcome(tool: PickerTool, result: CommandResult): PickerOutcome {
  return classifyByTool[tool](result);
}
