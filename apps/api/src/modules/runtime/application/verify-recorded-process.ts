import { findProcessMismatch, type ProcessMismatch } from '../domain/process-identity.js';
import type { LlamaServerBinaryLocator, ProcessIdentityProbe, RuntimeProcessRecord } from './llama-server-ports.js';

export interface VerifyRecordedProcessDependencies {
  readonly binaryLocator: LlamaServerBinaryLocator;
  readonly identityProbe: ProcessIdentityProbe;
  readonly platform: NodeJS.Platform;
  readonly signal: AbortSignal;
}

export type DroppedRecordReason = ProcessMismatch | 'no-llama-server-to-compare' | 'no-such-process';

export type RecordedProcessVerification =
  | { readonly kind: 'another-process'; readonly reason: DroppedRecordReason }
  | { readonly kind: 'unverifiable'; readonly cause: unknown }
  | { readonly kind: 'verified'; readonly record: RuntimeProcessRecord };

export async function verifyRecordedProcess(
  record: RuntimeProcessRecord,
  { binaryLocator, identityProbe, platform, signal }: VerifyRecordedProcessDependencies,
): Promise<RecordedProcessVerification> {
  try {
    const identity = await identityProbe.read(record.pid, { signal });

    if (identity === null) {
      return { kind: 'another-process', reason: 'no-such-process' };
    }

    const executablePath = record.executablePath ?? binaryLocator.locate()?.executablePath ?? null;

    if (executablePath === null) {
      return { kind: 'another-process', reason: 'no-llama-server-to-compare' };
    }

    const mismatch = findProcessMismatch(identity, { executablePath, startTime: record.processStartTime }, platform);

    if (mismatch !== null) {
      return { kind: 'another-process', reason: mismatch };
    }

    return {
      kind: 'verified',
      record: { ...record, executablePath, processStartTime: record.processStartTime ?? identity.startTime },
    };
  } catch (cause) {
    return { cause, kind: 'unverifiable' };
  }
}
