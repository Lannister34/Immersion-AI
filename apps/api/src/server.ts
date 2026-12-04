import { buildApiApp } from './app.js';
import { createApiDependencies } from './composition/api-dependencies.js';
import { createApiModules } from './composition/create-api-modules.js';
import { type ApiConfig, ApiConfigError } from './config/api-config.js';
import { readApiConfig } from './config/read-api-config.js';
import { bootApiServer } from './lifecycle/boot-api-server.js';
import { registerShutdownSignals } from './lifecycle/register-shutdown-signals.js';
import { runStartupMaintenance } from './lifecycle/startup-maintenance.js';

let config: ApiConfig;

try {
  config = readApiConfig();
} catch (error) {
  if (!(error instanceof ApiConfigError)) {
    throw error;
  }

  console.error(error.message);
  process.exit(1);
}

const dependencies = createApiDependencies(config);
const modules = createApiModules(dependencies);
const app = buildApiApp(dependencies, modules);

registerShutdownSignals(app, { signals: process, exit: process.exit, deadlineMs: 5_000 });

bootApiServer(app, {
  address: config,
  runStartupMaintenance: () =>
    runStartupMaintenance({ dataRoot: config.dataRoot, clock: dependencies.clock, logger: dependencies.logger }),
  reconnectRuntime: () => modules.runtime.reconnect(),
}).catch(() => {
  process.exitCode = 1;
});
