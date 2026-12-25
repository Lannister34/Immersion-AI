import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import type { CommandRunner } from '../../../platform/process/command-runner.js';
import type { LlamaServerHost } from '../application/llama-server-ports.js';
import { createLlamaHealthProbe } from './llama-health-probe.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';
import { createNodeProcessControl } from './node-process-control.js';
import { createProcessIdentityProbe } from './process-identity-probe.js';

export interface NodeLlamaServerHostOptions {
  readonly commandRunner: CommandRunner;
  readonly httpFetch: HttpFetch;
  readonly platform: NodeJS.Platform;
}

export function createNodeLlamaServerHost({
  commandRunner,
  httpFetch,
  platform,
}: NodeLlamaServerHostOptions): LlamaServerHost {
  return {
    healthProbe: createLlamaHealthProbe({ httpFetch }),
    identityProbe: createProcessIdentityProbe({ commandRunner, platform }),
    launcher: createNodeLlamaServerLauncher(),
    processControl: createNodeProcessControl({ commandRunner, platform }),
  };
}
