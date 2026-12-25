import type { LogPort } from '../../../platform/logging/log-port.js';
import type { HttpFetch } from '../../../platform/outbound-http/http-fetch.js';
import type { LlamaServerHost } from '../application/llama-server-ports.js';
import { createLlamaHealthProbe } from './llama-health-probe.js';
import { createNodeLlamaServerLauncher } from './node-llama-server-launcher.js';
import { createNodeProcessControl } from './node-process-control.js';

export interface NodeLlamaServerHostOptions {
  readonly httpFetch: HttpFetch;
  readonly logger: LogPort;
}

export function createNodeLlamaServerHost({ httpFetch, logger }: NodeLlamaServerHostOptions): LlamaServerHost {
  return {
    healthProbe: createLlamaHealthProbe({ httpFetch }),
    launcher: createNodeLlamaServerLauncher(),
    processControl: createNodeProcessControl({ logger }),
  };
}
