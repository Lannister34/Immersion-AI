import type { RuntimeConfigSnapshot, RuntimeEngineInfo, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';

import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';

export interface RuntimeStartConfig extends Omit<RuntimeConfigSnapshot, 'modelsDirs'> {
  mmprojPath?: string | undefined;
  modelName: string;
  modelPath: string;
}

export interface RuntimeProcess {
  getState(): RuntimeStatusSnapshot;
  isStopAwaited(): boolean;
  getEngineInfo(): RuntimeEngineInfo;
  getVisionProjectorPath(): string | null;
  getLogs(): Promise<string[]>;
  start(config: RuntimeStartConfig): Promise<void>;
  stop(turns: SerialQueue): Promise<void>;
  renameModel(modelPath: string, modelName: string): void;
  waitUntilSettled(): Promise<RuntimeStatusSnapshot>;
  reconnect(): Promise<void>;
  dispose(): void;
}
