import type { RuntimeConfigSnapshot, RuntimeEngineInfo, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';

export interface RuntimeStartConfig extends Omit<RuntimeConfigSnapshot, 'modelsDirs'> {
  mmprojPath?: string | undefined;
  modelName: string;
  modelPath: string;
}

export interface RuntimeProcess {
  getState(): RuntimeStatusSnapshot;
  getEngineInfo(): RuntimeEngineInfo;
  getVisionProjectorPath(): string | null;
  getLogs(): string[];
  start(config: RuntimeStartConfig): Promise<void>;
  stop(): Promise<void>;
  renameModel(modelPath: string, modelName: string): void;
  waitUntilSettled(): Promise<RuntimeStatusSnapshot>;
  reconnect(): Promise<void>;
  dispose(): void;
}
