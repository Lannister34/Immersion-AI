import { isExpectedProcess } from '../domain/process-identity.js';
import type { LlamaServerBinaryLocator, ProcessIdentityProbe, RuntimeProcessRecord } from './llama-server-ports.js';

export interface VerifyRecordedProcessDependencies {
  readonly binaryLocator: LlamaServerBinaryLocator;
  readonly identityProbe: ProcessIdentityProbe;
  readonly platform: NodeJS.Platform;
  readonly signal: AbortSignal;
}

export type RecordedProcessVerification =
  | { readonly kind: 'another-process' }
  | { readonly kind: 'unverifiable'; readonly cause: unknown }
  | { readonly kind: 'verified'; readonly record: RuntimeProcessRecord };

export async function verifyRecordedProcess(
  record: RuntimeProcessRecord,
  { binaryLocator, identityProbe, platform, signal }: VerifyRecordedProcessDependencies,
): Promise<RecordedProcessVerification> {
  try {
    const identity = await identityProbe.read(record.pid, { signal });
    const executablePath = record.executablePath ?? binaryLocator.locate()?.executablePath ?? null;

    if (
      identity === null ||
      executablePath === null ||
      !isExpectedProcess(identity, { executablePath, startTime: record.processStartTime }, platform)
    ) {
      return { kind: 'another-process' };
    }

    return {
      kind: 'verified',
      record: { ...record, executablePath, processStartTime: record.processStartTime ?? identity.startTime },
    };
  } catch (cause) {
    return { cause, kind: 'unverifiable' };
  }
}
