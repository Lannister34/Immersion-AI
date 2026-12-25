import { filePathIdentity } from './file-path-identity.js';

const START_TIME_TOLERANCE_MS = 2_000;

export type ProcessImage =
  | { readonly kind: 'command-line'; readonly commandLine: string }
  | { readonly kind: 'executable-path'; readonly path: string };

export interface ProcessIdentity {
  readonly image: ProcessImage;
  readonly startTime: string;
}

export interface ExpectedProcess {
  readonly executablePath: string;
  readonly startTime: string | null;
}

function runsExecutable(image: ProcessImage, executablePath: string, platform: NodeJS.Platform): boolean {
  if (image.kind === 'command-line') {
    return image.commandLine === executablePath || image.commandLine.startsWith(`${executablePath} `);
  }

  return filePathIdentity(image.path, platform) === filePathIdentity(executablePath, platform);
}

export function isExpectedProcess(
  { image, startTime }: ProcessIdentity,
  expected: ExpectedProcess,
  platform: NodeJS.Platform,
): boolean {
  if (!runsExecutable(image, expected.executablePath, platform)) {
    return false;
  }

  return (
    expected.startTime === null ||
    Math.abs(Date.parse(startTime) - Date.parse(expected.startTime)) <= START_TIME_TOLERANCE_MS
  );
}
