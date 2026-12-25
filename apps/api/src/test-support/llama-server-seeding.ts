import path from 'node:path';

import type { RuntimeLaunchConfig } from '@immersion/contracts/runtime';

import { createRuntimeProcessRecordFile } from '../modules/runtime/index.js';
import { createSerialQueue } from '../platform/concurrency/serial-queue.js';
import { FAKE_PROCESS_START_TIME } from './fake-llama-server-host.js';
import { PID_NO_SYSTEM_ASSIGNS } from './pid-no-system-assigns.js';
import type { TestApi } from './test-api.js';

export interface SeededLlamaServer {
  readonly modelPath: string;
  readonly modelName?: string;
  readonly port?: number;
  readonly mmprojPath?: string | null;
  readonly launchConfig?: RuntimeLaunchConfig | null;
}

const SEEDED_PORT = 6006;

export async function leaveLlamaServerBehind(
  { dataRoot, dependencies, llamaServer }: TestApi,
  {
    launchConfig = null,
    mmprojPath = null,
    modelPath,
    modelName = path.basename(modelPath),
    port = SEEDED_PORT,
  }: SeededLlamaServer,
): Promise<number> {
  const { logger, runtimeProcess } = dependencies;
  const { executablePath } = runtimeProcess.getEngineInfo();
  const pid = PID_NO_SYSTEM_ASSIGNS;

  if (executablePath === null) {
    throw new Error('A seeded llama-server needs a binary to run: create the api with llamaServerBinary: true.');
  }

  const { status } = runtimeProcess.getState();

  if (status !== 'idle') {
    throw new Error(`The app already reports ${status}. Seed once per app, before any start or stop.`);
  }

  await createRuntimeProcessRecordFile({
    filePath: path.join(dataRoot, '.llm-server.json'),
    logger,
    queue: createSerialQueue(),
  }).write({
    executablePath,
    ...(launchConfig === null ? {} : { launchConfig }),
    mmprojPath,
    model: modelName,
    modelPath,
    pid,
    port,
    processStartTime: FAKE_PROCESS_START_TIME,
  });
  llamaServer.leaveRunning(pid, executablePath);
  llamaServer.setHealthy(port, true);

  return pid;
}

export async function seedRunningLlamaServer(api: TestApi, server: SeededLlamaServer): Promise<number> {
  const pid = await leaveLlamaServerBehind(api, server);
  await api.modules.runtime.reconnect();
  const adopted = api.dependencies.runtimeProcess.getState();

  if (adopted.status !== 'running' || adopted.pid !== pid) {
    throw new Error(
      `The app did not adopt the seeded llama-server: it reports ${adopted.status}. Seed once per app, before any start or stop.`,
    );
  }

  return pid;
}
