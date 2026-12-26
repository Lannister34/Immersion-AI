import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { API_MODULE_EDGES } from '../src/boundaries/boundary-config.mjs';
import { BoundaryGateError } from '../src/boundaries/boundary-gate-error.mjs';
import { findBoundaryViolations } from '../src/boundaries/find-boundary-violations.mjs';
import { findModuleEdgeCycle } from '../src/boundaries/module-edge-cycle.mjs';

const EDGES = { chats: ['settings'], generation: ['chats'], settings: [], indexing: [] };
const ALLOWANCES = {
  contracts: { externals: [/^zod(?:\/|$)/], workspacePackages: [], nodeBuiltins: false },
  domain: { externals: [], workspacePackages: [], nodeBuiltins: false },
};
const CONTRACT_EXPORTS = new Map([['contracts', new Set(['.', './chats'])]]);

function find(files, { edges = EDGES, packageExports = CONTRACT_EXPORTS } = {}) {
  const sources = new Map(Object.entries(files));
  const violations = findBoundaryViolations({
    sources,
    packageExports,
    config: { apiModuleEdges: edges, packageImportAllowances: ALLOWANCES },
    GateError: BoundaryGateError,
  });
  return [...violations].flatMap(([file, list]) =>
    list.map(({ rule, line, message }) => ({ file, rule, line, message })),
  );
}

function rulesOf(found, rule) {
  return found.filter((violation) => violation.rule === rule);
}

const API = 'apps/api/src';
const CHATS_INDEX = `${API}/modules/chats/index.ts`;
const CHATS_REPOSITORY = `${API}/modules/chats/application/chat-repository.ts`;

describe('API module rules', () => {
  it('flags an API import that bypasses the module index', () => {
    const found = find({
      [CHATS_REPOSITORY]: 'export interface ChatRepository { read(): void }\n',
      [CHATS_INDEX]: "export type { ChatRepository } from './application/chat-repository.js';\n",
      [`${API}/modules/generation/application/reply.ts`]:
        "import type { ChatRepository } from '../../chats/application/chat-repository.js';\nexport type Reply = ChatRepository;\n",
    });

    assert.deepEqual(
      rulesOf(found, 'api-module-surface').map(({ file, line }) => [file, line]),
      [[`${API}/modules/generation/application/reply.ts`, 1]],
    );
  });

  it('allows an API module to import its own internals and another module through its index', () => {
    const found = find({
      [CHATS_REPOSITORY]: 'export interface ChatRepository { read(): void }\n',
      [`${API}/modules/chats/application/list-chats.ts`]:
        "import type { ChatRepository } from './chat-repository.js';\nexport type Listed = ChatRepository;\n",
      [CHATS_INDEX]: "export type { ChatRepository } from './application/chat-repository.js';\n",
      [`${API}/modules/generation/application/reply.ts`]:
        "import type { ChatRepository } from '../../chats/index.js';\nexport type Reply = ChatRepository;\n",
    });

    assert.deepEqual(rulesOf(found, 'api-module-surface'), []);
    assert.deepEqual(rulesOf(found, 'api-module-direction'), []);
  });

  it('flags an API edge missing from the table, including a type-only import', () => {
    const found = find({
      [CHATS_INDEX]: "export type { Chat } from './chat.js';\n",
      [`${API}/modules/chats/chat.ts`]: 'export interface Chat { id: string }\n',
      [`${API}/modules/settings/chat-settings.ts`]:
        "import type { Chat } from '../chats/index.js';\nexport type Configured = Chat;\n",
    });

    assert.deepEqual(
      rulesOf(found, 'api-module-direction').map(({ file, message }) => [file, message]),
      [
        [
          `${API}/modules/settings/chat-settings.ts`,
          'adds the module edge settings -> chats, which API_MODULE_EDGES does not allow',
        ],
      ],
    );
  });

  it('lets indexing import chats by value and by type under the repository table, but not chats import indexing', () => {
    const found = find(
      {
        [CHATS_INDEX]: "export { chatTitle } from './chat.js';\nexport type { Chat } from './chat.js';\n",
        [`${API}/modules/chats/chat.ts`]: "export interface Chat { id: string }\nexport const chatTitle = 'chat';\n",
        [`${API}/modules/indexing/index.ts`]: "export { indexChat } from './chat-index.js';\n",
        [`${API}/modules/indexing/chat-index.ts`]:
          "import { chatTitle } from '../chats/index.js';\nimport type { Chat } from '../chats/index.js';\n" +
          'export function indexChat(chat: Chat): string { return chatTitle + chat.id; }\n',
        [`${API}/modules/chats/list-chats.ts`]:
          "import { indexChat } from '../indexing/index.js';\nexport const listed = indexChat({ id: 'a' });\n",
      },
      { edges: API_MODULE_EDGES },
    );

    assert.equal(findModuleEdgeCycle(API_MODULE_EDGES), null);
    assert.deepEqual(
      rulesOf(found, 'api-module-direction').map(({ file, line, message }) => [file, line, message]),
      [
        [
          `${API}/modules/chats/list-chats.ts`,
          1,
          'adds the module edge chats -> indexing, which API_MODULE_EDGES does not allow',
        ],
      ],
    );
  });

  it('flags a module importing composition, and any import of server.ts, even from a test', () => {
    const found = find({
      [`${API}/composition/create-api-modules.ts`]: 'export function createApiModules(): void {}\n',
      [`${API}/server.ts`]: 'export {};\n',
      [`${API}/modules/chats/wire.ts`]:
        "import { createApiModules } from '../../composition/create-api-modules.js';\ncreateApiModules();\n",
      [`${API}/modules/chats/wire.test.ts`]:
        "import { createApiModules } from '../../composition/create-api-modules.js';\nimport '../../server.js';\ncreateApiModules();\n",
      [`${API}/composition/uses-server.ts`]: "import '../server.js';\n",
    });

    assert.deepEqual(
      rulesOf(found, 'api-layer')
        .map(({ file, line }) => [file, line])
        .sort(([left], [right]) => left.localeCompare(right)),
      [
        [`${API}/composition/uses-server.ts`, 1],
        [`${API}/modules/chats/wire.test.ts`, 2],
        [`${API}/modules/chats/wire.ts`, 1],
      ],
    );
  });

  it('flags a declaration or an import inside an API index', () => {
    const found = find({
      [CHATS_INDEX]:
        "import { z } from 'zod';\nexport const chatsModuleId = 'chats' as const;\nexport { z };\nexport type { Chat } from './chat.js';\n",
      [`${API}/modules/chats/chat.ts`]: 'export interface Chat { id: string }\n',
    });

    assert.deepEqual(
      rulesOf(found, 'api-module-entry').map(({ line }) => line),
      [1, 2, 3],
    );
  });

  it('flags an API index export that nothing outside the module imports', () => {
    const found = find({
      [CHATS_INDEX]: "export { listChats, ChatGone } from './chats.js';\n",
      [`${API}/modules/chats/chats.ts`]:
        'export function listChats(): string[] { return []; }\nexport class ChatGone extends Error {}\n',
      [`${API}/modules/chats/chats.test.ts`]: "import { ChatGone } from './index.js';\nnew ChatGone();\n",
      [`${API}/composition/wire.ts`]: "import { listChats } from '../modules/chats/index.js';\nlistChats();\n",
    });

    assert.deepEqual(
      rulesOf(found, 'api-unused-surface-export').map(({ message }) => message),
      ['exports ChatGone, which nothing outside module chats imports'],
    );
  });

  it('counts tests, the test support and a namespace import as consumers, and reads names through export *', () => {
    const found = find({
      [CHATS_INDEX]: "export * from './chats.js';\nexport { ChatGone } from './errors.js';\n",
      [`${API}/modules/chats/chats.ts`]: 'export function listChats(): string[] { return []; }\n',
      [`${API}/modules/chats/errors.ts`]: 'export class ChatGone extends Error {}\n',
      [`${API}/chats.test.ts`]: "import { listChats } from './modules/chats/index.js';\nlistChats();\n",
      [`${API}/test-support/chat-fixture.ts`]:
        "import { ChatGone } from '../modules/chats/index.js';\nnew ChatGone();\n",
      [`${API}/modules/settings/index.ts`]: "export { readSettings } from './read.js';\n",
      [`${API}/modules/settings/read.ts`]: 'export function readSettings(): void {}\n',
      [`${API}/composition/settings.ts`]:
        "import * as settings from '../modules/settings/index.js';\nsettings.readSettings();\n",
    });

    assert.deepEqual(rulesOf(found, 'api-unused-surface-export'), []);
  });

  it('rejects a cyclic API edge table at load', () => {
    assert.throws(
      () => find({}, { edges: { chats: ['indexing'], indexing: ['chats'] } }),
      (error) => error instanceof BoundaryGateError && error.message.includes('chats -> indexing -> chats'),
    );
  });
});

describe('API Node module owners', () => {
  const SPAWN = "import { spawn } from 'node:child_process';\nspawn('llama-server');\n";

  function ownerViolations(files) {
    return rulesOf(find(files), 'api-node-module-owner');
  }

  it('lets only the command runner folder and the runtime adapters import child_process, their tests included', () => {
    const owners = [
      `${API}/platform/process/node-command-runner.ts`,
      `${API}/platform/process/node-command-runner.test.ts`,
      `${API}/modules/runtime/infrastructure/node-llama-server-launcher.ts`,
      `${API}/modules/runtime/infrastructure/node-llama-server-launcher.test.ts`,
    ];
    const others = [
      `${API}/app.ts`,
      `${API}/runtime-controls.test.ts`,
      `${API}/composition/api-dependencies.ts`,
      `${API}/config/read-api-config.ts`,
      `${API}/platform/process-list.ts`,
      `${API}/platform/storage/atomic-file.ts`,
      `${API}/modules/chats/infrastructure/file-chat-repository.ts`,
      `${API}/modules/runtime/application/llm-process-manager.ts`,
      `${API}/modules/runtime/application/llm-process-manager.test.ts`,
      `${API}/test-support/fake-llama-server-host.ts`,
    ];

    const found = ownerViolations(Object.fromEntries([...owners, ...others].map((file) => [file, SPAWN])));

    assert.deepEqual(
      found.map(({ file }) => file),
      others,
    );
    assert.equal(
      found[0].message,
      'imports node:child_process, which only platform/process/ and modules/runtime/infrastructure/ import; ' +
        'run a command through CommandRunner, and llama-server through LlamaServerHost',
    );
  });

  it('sees child_process without the node: scheme and in every import form', () => {
    const found = ownerViolations({
      [`${API}/modules/chats/spawn.ts`]:
        "import { spawn } from 'child_process';\n" +
        "import type { ChildProcess } from 'node:child_process';\n" +
        "export { exec } from 'node:child_process';\n" +
        "export const lazy = () => import('node:child_process');\n" +
        "export type Child = import('node:child_process').ChildProcess | ChildProcess | typeof spawn;\n",
    });

    assert.deepEqual(
      found.map(({ line }) => line),
      [1, 2, 3, 4, 5],
    );
  });

  it('lets only the outbound HTTP folder and test support import undici, whose own fetch passes HttpFetch by', () => {
    const REQUEST = "import { request } from 'undici';\nexport const send = request;\n";
    const owners = [
      `${API}/platform/outbound-http/dispatcher-without-timeouts.ts`,
      `${API}/platform/outbound-http/dispatcher-without-timeouts.test.ts`,
      `${API}/test-support/use-global-dispatcher.ts`,
    ];
    const others = [
      `${API}/modules/generation/infrastructure/provider-clients/http.ts`,
      `${API}/modules/providers/provider-health.test.ts`,
      `${API}/platform/http/problem.ts`,
    ];

    const found = ownerViolations(Object.fromEntries([...owners, ...others].map((file) => [file, REQUEST])));

    assert.deepEqual(
      found.map(({ file }) => file),
      others,
    );
    assert.equal(
      found[0].message,
      'imports undici, which only platform/outbound-http/ and test-support/ import; ' +
        'send a request through the injected HttpFetch',
    );
  });

  it('sees an owned package imported by a path inside it, and no package whose name only starts the same', () => {
    const found = ownerViolations({
      [`${API}/modules/chats/request.ts`]:
        "import { request } from 'undici/index.js';\n" +
        "import type Agent from 'undici/types/agent.js';\n" +
        "import { mock } from 'undici-mock';\n" +
        'export const send = [request, mock] as unknown as Agent;\n',
    });

    assert.deepEqual(
      found.map(({ line }) => line),
      [1, 2],
    );
  });

  it('refuses the process module in every API file, since its env passes noProcessEnv by', () => {
    const found = ownerViolations({
      [`${API}/config/read-api-config.ts`]: "import { env } from 'node:process';\nexport const settings = env;\n",
      [`${API}/platform/process/shell.ts`]: "import process from 'process';\nexport const shell = process.env;\n",
      [`${API}/platform/clock/clock.ts`]: "import { hrtime } from 'node:perf_hooks';\nexport const clock = hrtime;\n",
      [`${API}/platform/clock/own.ts`]: "import { env } from './process.js';\nexport const own = env;\n",
      'apps/web/dev-server/upstream.ts': SPAWN,
    });

    assert.deepEqual(
      found.map(({ file }) => file),
      [`${API}/config/read-api-config.ts`, `${API}/platform/process/shell.ts`],
    );
  });
});

describe('package rules', () => {
  it('flags contracts importing anything but zod', () => {
    const found = find({
      'packages/contracts/src/chats/index.ts':
        "import { z } from 'zod';\nimport { produce } from 'immer';\nexport const a = z.string();\n",
      'packages/contracts/src/chats/index.test.ts': "import { it } from 'vitest';\nit('runs', () => {});\n",
    });

    assert.deepEqual(
      rulesOf(found, 'package-imports').map(({ file, line }) => [file, line]),
      [['packages/contracts/src/chats/index.ts', 2]],
    );
  });

  it('flags domain importing an @immersion package or a node: module', () => {
    const found = find({
      'packages/domain/src/chats/rule.ts':
        "import { readFileSync } from 'node:fs';\nimport path from 'path';\nimport type { Chat } from '@immersion/contracts/chats';\nexport type Rule = Chat;\n",
    });

    assert.deepEqual(
      rulesOf(found, 'package-imports').map(({ line }) => line),
      [1, 2, 3],
    );
  });

  it('flags a package importing an app, by path or by name', () => {
    const found = find({
      'packages/domain/src/chats/rule.ts':
        "import { x } from '../../../../apps/api/src/modules/chats/index.js';\nimport { y } from '@immersion/web';\nexport const z = [x, y];\n",
    });

    assert.deepEqual(
      rulesOf(found, 'package-imports').map(({ line }) => line),
      [1, 2],
    );
  });

  it('flags an undeclared package subpath', () => {
    const found = find({
      [`${API}/modules/chats/chat.ts`]:
        "import type { A } from '@immersion/contracts';\nimport type { B } from '@immersion/contracts/chats';\nimport type { C } from '@immersion/contracts/chats/chat-schema';\nexport type D = [A, B, C];\n",
    });

    assert.deepEqual(
      rulesOf(found, 'package-subpath').map(({ line, message }) => [line, message]),
      [
        [
          3,
          'imports @immersion/contracts/chats/chat-schema, but packages/contracts/package.json exports no ./chats/chat-schema',
        ],
      ],
    );
  });

  it('flags a contract schema without its inferred type', () => {
    const found = find({
      'packages/contracts/src/chats/index.ts':
        "import { z } from 'zod';\nexport const ChatIdSchema = z.string();\nexport type ChatId = z.infer<typeof ChatIdSchema>;\nexport const ChatTitleSchema = z.string();\n",
      'packages/contracts/src/chats/index.test.ts':
        "import { z } from 'zod';\nexport const LocalSchema = z.string();\n",
    });

    assert.deepEqual(
      rulesOf(found, 'contract-schema-type').map(({ file, line }) => [file, line]),
      [['packages/contracts/src/chats/index.ts', 4]],
    );
  });
});

describe('import reading', () => {
  it('resolves .js specifiers, folder indexes, dynamic imports and non-ASCII file names', () => {
    const found = find({
      [CHATS_INDEX]: "export { список } from './список.js';\n",
      [`${API}/modules/chats/список.ts`]: 'export const список = 1;\n',
      [`${API}/modules/generation/lazy.ts`]:
        "export async function load(): Promise<unknown> { return import('../chats/список.js'); }\n",
      [`${API}/modules/generation/folder.ts`]: "import { список } from '../chats';\nexport const value = список;\n",
    });

    assert.deepEqual(
      rulesOf(found, 'api-module-surface').map(({ file }) => file),
      [`${API}/modules/generation/lazy.ts`],
    );
    assert.deepEqual(rulesOf(found, 'api-unused-surface-export'), []);
  });
});

describe('consumers of a module index', () => {
  it('counts a re-export by its source name, and a namespace re-export, as using the index', () => {
    const found = find({
      [CHATS_INDEX]: "export { chatTitle } from './chat.js';\n",
      [`${API}/modules/chats/chat.ts`]: "export const chatTitle = 'title';\n",
      [`${API}/modules/settings/index.ts`]: "export { readSettings } from './read.js';\n",
      [`${API}/modules/settings/read.ts`]: 'export function readSettings(): void {}\n',
      [`${API}/composition/titles.ts`]: "export { chatTitle as title } from '../modules/chats/index.js';\n",
      [`${API}/composition/settings.ts`]: "export * as settings from '../modules/settings/index.js';\n",
    });

    assert.deepEqual(rulesOf(found, 'api-unused-surface-export'), []);
  });

  it('counts an import() type as using every name of the index', () => {
    const found = find({
      [CHATS_INDEX]: "export type { Chat } from './chat.js';\n",
      [`${API}/modules/chats/chat.ts`]: 'export interface Chat { id: string }\n',
      [`${API}/composition/types.ts`]: "export type Chat = import('../modules/chats/index.js').Chat;\n",
    });

    assert.deepEqual(rulesOf(found, 'api-unused-surface-export'), []);
  });
});

describe('contract schema exports', () => {
  it('reads a schema exported through an export list', () => {
    const found = find({
      'packages/contracts/src/chats/index.ts':
        "import { z } from 'zod';\nconst ChatSchema = z.string();\nconst TitleSchema = z.string();\n" +
        'export type Title = z.infer<typeof TitleSchema>;\nexport { ChatSchema, TitleSchema };\n',
    });

    assert.deepEqual(
      rulesOf(found, 'contract-schema-type').map(({ line, message }) => [line, message.split(';')[0]]),
      [[5, 'exports ChatSchema without its type']],
    );
  });
});
