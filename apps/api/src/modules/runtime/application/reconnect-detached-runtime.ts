import type { LogPort } from '../../../platform/logging/log-port.js';
import type { ModelScanner } from './model-scanner.js';
import { nameRunningModel } from './name-running-model.js';
import type { RuntimeConfigStore } from './runtime-config-store.js';
import type { RuntimeProcess } from './runtime-process.js';

export interface ReconnectDetachedRuntimeDependencies {
  readonly logger: LogPort;
  readonly modelScanner: Pick<ModelScanner, 'scan'>;
  readonly runtimeConfig: Pick<RuntimeConfigStore, 'read'>;
  readonly runtimeProcess: Pick<RuntimeProcess, 'getState' | 'reconnect' | 'renameModel'>;
}

async function nameAdoptedModel({
  logger,
  modelScanner,
  runtimeConfig,
  runtimeProcess,
}: ReconnectDetachedRuntimeDependencies): Promise<void> {
  try {
    if (runtimeProcess.getState().modelPath === null) {
      return;
    }

    const { modelsDirs } = runtimeConfig.read();
    const { models } = await modelScanner.scan(modelsDirs);
    nameRunningModel({ models, modelsDirs }, { runtimeConfig, runtimeProcess });
  } catch (error) {
    logger.warn({ err: error }, 'llm-process: could not look up the listed name of the adopted model');
  }
}

export async function reconnectDetachedRuntime(dependencies: ReconnectDetachedRuntimeDependencies): Promise<void> {
  const { logger, runtimeProcess } = dependencies;

  try {
    await Promise.all([runtimeProcess.reconnect(), nameAdoptedModel(dependencies)]);

    const { status, model, port, pid } = runtimeProcess.getState();

    logger.info({ status, model, port, pid }, 'llm-process: reconnect finished');
  } catch (error) {
    logger.error({ err: error }, 'llm-process: reconnect error');
  }
}
