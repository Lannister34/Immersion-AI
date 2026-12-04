import { type ApiListenAddress, type ListenableApi, startApiServer } from './start-api-server.js';

export interface ApiBootSequence {
  readonly address: ApiListenAddress;
  readonly runStartupMaintenance: () => Promise<void>;
  readonly reconnectRuntime: () => Promise<void>;
}

export async function bootApiServer(
  app: ListenableApi,
  { address, runStartupMaintenance, reconnectRuntime }: ApiBootSequence,
): Promise<void> {
  await runStartupMaintenance();
  await startApiServer(app, address);
  await reconnectRuntime().catch((error: unknown) => {
    app.log.error({ err: error }, 'API is serving, but reconnecting the runtime failed');
  });
}
