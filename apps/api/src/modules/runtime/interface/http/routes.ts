import {
  ApplyRuntimeContextCommandSchema,
  PickRuntimeDirectoryCommandSchema,
  PickRuntimeDirectoryResponseSchema,
  RuntimeConfigCommandSchema,
  RuntimeStartCommandSchema,
  RuntimeStopCommandSchema,
} from '@immersion/contracts/runtime';
import type { FastifyPluginAsync } from 'fastify';

import type { SerialQueue } from '../../../../platform/concurrency/serial-queue.js';
import { clientDisconnectSignal } from '../../../../platform/http/client-disconnect-signal.js';
import { parseRequest } from '../../../../platform/http/parse-request.js';
import { applyRuntimeContext } from '../../application/apply-runtime-context.js';
import type { DirectoryPicker } from '../../application/directory-picker.js';
import { getRuntimeLogs } from '../../application/get-runtime-logs.js';
import { type GetRuntimeOverviewDependencies, getRuntimeOverview } from '../../application/get-runtime-overview.js';
import type { ModelScanner } from '../../application/model-scanner.js';
import type { RuntimeConfigStore } from '../../application/runtime-config-store.js';
import type { GenerationActivity, LaunchContextSource } from '../../application/runtime-ports.js';
import type { RuntimeProcess } from '../../application/runtime-process.js';
import { startRuntime } from '../../application/start-runtime.js';
import { stopRuntime } from '../../application/stop-runtime.js';
import { updateRuntimeConfig } from '../../application/update-runtime-config.js';

export interface RuntimeRoutesDependencies extends GetRuntimeOverviewDependencies {
  readonly directoryPicker: DirectoryPicker;
  readonly generationActivity: GenerationActivity;
  readonly launchContext: LaunchContextSource;
  readonly lifecycle: SerialQueue;
  readonly modelScanner: ModelScanner;
  readonly runtimeConfig: RuntimeConfigStore;
  readonly runtimeProcess: RuntimeProcess;
}

export function createRuntimeRoutes(dependencies: RuntimeRoutesDependencies): FastifyPluginAsync {
  return async (app) => {
    app.get('/overview', async () => getRuntimeOverview(dependencies));

    app.get('/logs', async () => getRuntimeLogs(dependencies));

    app.put('/config', async (request) =>
      updateRuntimeConfig(parseRequest(RuntimeConfigCommandSchema, request.body), dependencies),
    );

    app.post('/start', async (request) => {
      const command = parseRequest(RuntimeStartCommandSchema, request.body);

      return dependencies.lifecycle.run(() => startRuntime(command, dependencies));
    });

    app.post('/apply-context', async (request) => {
      const command = parseRequest(ApplyRuntimeContextCommandSchema, request.body);

      return dependencies.lifecycle.run(() => applyRuntimeContext(command, dependencies));
    });

    app.post('/pick-directory', async (request, reply) => {
      const command = parseRequest(PickRuntimeDirectoryCommandSchema, request.body);
      const path = await dependencies.directoryPicker.pick(command.initialPath ?? '', {
        signal: clientDisconnectSignal(reply.raw),
      });

      return PickRuntimeDirectoryResponseSchema.parse({ path });
    });

    app.post('/stop', async (request) => {
      parseRequest(RuntimeStopCommandSchema, request.body);

      return stopRuntime(dependencies);
    });
  };
}
