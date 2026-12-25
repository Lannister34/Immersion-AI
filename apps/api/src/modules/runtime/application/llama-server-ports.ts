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
  hasExited(): boolean;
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

export interface LlamaHealthProbe {
  isHealthy(port: number, timeoutMs: number): Promise<boolean>;
}

export interface LlamaServerHost {
  readonly healthProbe: LlamaHealthProbe;
  readonly launcher: LlamaServerLauncher;
  readonly processControl: OsProcessControl;
}

export interface RuntimeProcessRecord {
  pid: number;
  port: number;
  model: string;
  modelPath: string;
  mmprojPath?: string | null;
  launchConfig?: unknown;
}

export interface RuntimeProcessRecordStore {
  read(): RuntimeProcessRecord | null;
  write(record: RuntimeProcessRecord): void;
  remove(): void;
}

export interface RuntimeLogFile {
  open(): void;
  write(line: string): void;
  close(): void;
  readTail(maxLines: number): string[];
}
