export const API_SOURCE_ROOT = 'apps/api/src/';

export const API_MODULE_EDGES = {
  characters: [],
  chats: ['settings'],
  generation: ['chats', 'prompting', 'providers', 'settings'],
  indexing: ['chats'],
  lorebooks: [],
  'openai-compat': ['generation', 'prompting', 'providers'],
  'prompt-library': [],
  prompting: ['settings'],
  providers: ['settings'],
  runtime: ['settings'],
  scenarios: [],
  settings: [],
  system: [],
};

export const API_LAYERS = [
  { name: 'modules', rank: 2, matches: (relative) => relative.startsWith('modules/') },
  { name: 'composition', rank: 3, matches: (relative) => relative.startsWith('composition/') },
  { name: 'app', rank: 4, matches: (relative) => relative.startsWith('lifecycle/') || relative === 'app.ts' },
  { name: 'server', rank: 5, matches: (relative) => relative === 'server.ts' },
];

export const API_SERVER_ENTRY = 'server.ts';

export const API_NODE_MODULE_OWNERS = {
  child_process: {
    folders: ['platform/process/', 'modules/runtime/infrastructure/'],
    instead: 'run a command through CommandRunner, and llama-server through LlamaServerHost',
  },
  process: {
    folders: [],
    instead: 'use the global process, whose env Biome keeps to config/read-api-config.ts',
  },
  undici: {
    folders: ['platform/outbound-http/', 'test-support/'],
    instead: 'send a request through the injected HttpFetch',
  },
};

export const PACKAGE_IMPORT_ALLOWANCES = {
  contracts: { externals: [/^zod(?:\/|$)/], workspacePackages: [], nodeBuiltins: false },
  domain: { externals: [], workspacePackages: [], nodeBuiltins: false },
};

export const CONTRACTS_SOURCE_ROOT = 'packages/contracts/src/';
