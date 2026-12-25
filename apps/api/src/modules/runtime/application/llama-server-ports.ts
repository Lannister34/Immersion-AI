import type { ProcessIdentity } from '../domain/process-identity.js';

export interface LlamaServerBinary {
  readonly executablePath: string;
  readonly runtimeRoot: string;
}

export interface LlamaServerBinaryLocator {
  locate(): LlamaServerBinary | null;
}

export type LlamaServerOutputStream = 'stderr' | 'stdout';

export type LlamaServerOutputListener = (stream: LlamaServerOutputStream, line: string) => void;

export interface LaunchedLlamaServer {
  readonly pid: number | null;
  onError(listener: (error: Error) => void): void;
  onExit(listener: (code: number | null) => void): void;
  terminate(): void;
  forceKill(): void;
}

export interface LlamaServerLauncher {
  launch(executablePath: string, args: readonly string[], onOutputLine: LlamaServerOutputListener): LaunchedLlamaServer;
}

export interface OsProcessControl {
  isAlive(pid: number): boolean;
  kill(pid: number): Promise<void>;
}

export interface ProcessIdentityReadOptions {
  readonly signal: AbortSignal;
}

export interface ProcessIdentityProbe {
  read(pid: number, options: ProcessIdentityReadOptions): Promise<ProcessIdentity | null>;
}

export interface LlamaHealthProbe {
  isHealthy(port: number, timeoutMs: number): Promise<boolean>;
}

export interface LlamaServerHost {
  readonly healthProbe: LlamaHealthProbe;
  readonly identityProbe: ProcessIdentityProbe;
  readonly launcher: LlamaServerLauncher;
  readonly processControl: OsProcessControl;
}

export interface RuntimeProcessRecord {
  readonly pid: number;
  readonly port: number;
  readonly model: string;
  readonly modelPath: string;
  readonly mmprojPath: string | null;
  readonly launchConfig?: unknown;
  readonly executablePath: string | null;
  readonly processStartTime: string | null;
}

export interface RuntimeProcessRecordStore {
  read(): RuntimeProcessRecord | null;
  write(record: RuntimeProcessRecord): Promise<void>;
  remove(): Promise<void>;
}

export interface RuntimeLogFile {
  open(): void;
  write(line: string): void;
  close(): void;
  readTail(maxLines: number): string[];
}
