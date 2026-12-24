import type { RuntimeConfigSnapshot } from '@immersion/contracts/runtime';

import { DEFAULT_LLAMA_SERVER_PORT } from './llama-server-address.js';

export const DEFAULT_RUNTIME_CONTEXT_SIZE = 8192;

export const DEFAULT_RUNTIME_SETTINGS = {
  port: DEFAULT_LLAMA_SERVER_PORT,
  gpuLayers: 0,
  contextSize: DEFAULT_RUNTIME_CONTEXT_SIZE,
  flashAttention: false,
  threads: 0,
} satisfies Omit<RuntimeConfigSnapshot, 'modelsDirs'>;
