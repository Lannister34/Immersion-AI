import path from 'node:path';

import type { ApiConfig } from '../config/api-config.js';
import {
  type CharacterAvatarStore,
  type CharacterCardStore,
  createFileCharacterAvatarStore,
  createFileCharacterCardStore,
} from '../modules/characters/index.js';
import { type ChatAttachmentStore, type ChatTranscriptStore, FileChatRepository } from '../modules/chats/index.js';
import {
  type ChatCompletionClient,
  type GenerationJobRegistry,
  InMemoryGenerationJobRegistry,
  ProviderChatCompletionClient,
  ProviderTokenCounter,
  systemUpdaterTimers,
  type TargetedTokenCounter,
  type UpdaterTimers,
  type WorldNotesUpdateTiming,
} from '../modules/generation/index.js';
import { type ChatIndex, type ChatIndexSource, InMemoryChatIndex } from '../modules/indexing/index.js';
import { createFileLorebookStore, type LorebookStore } from '../modules/lorebooks/index.js';
import { createFileLibraryPromptStore, type LibraryPromptStore } from '../modules/prompt-library/index.js';
import { ProviderVisionProbe, type VisionProbe } from '../modules/providers/index.js';
import {
  createLlamaServerBinaryLocator,
  createNativeDirectoryPicker,
  createNodeLlamaServerHost,
  createRuntimeLogTail,
  createRuntimeProcessRecordFile,
  type DirectoryPicker,
  type LlamaServerHost,
  LlmProcessManager,
  ModelDirectoryScanner,
  type ModelScanner,
  RuntimeConfigRepository,
  type RuntimeConfigStore,
  type RuntimeProcess,
} from '../modules/runtime/index.js';
import { createFileScenarioStore, type ScenarioStore } from '../modules/scenarios/index.js';
import { type UserSettingsDocument, UserSettingsFile } from '../modules/settings/index.js';
import type { Clock } from '../platform/clock/clock.js';
import { systemClock } from '../platform/clock/system-clock.js';
import { createKeyedSerialQueue } from '../platform/concurrency/keyed-serial-queue.js';
import { createSerialQueue } from '../platform/concurrency/serial-queue.js';
import { type ApiLogger, createApiLogger } from '../platform/logging/api-logger.js';
import { globalHttpFetch } from '../platform/outbound-http/global-http-fetch.js';
import type { HttpFetch } from '../platform/outbound-http/http-fetch.js';
import { nodeCommandRunner } from '../platform/process/node-command-runner.js';
import { apiProblems } from './api-problems.js';

export interface ApiDependencies {
  readonly config: ApiConfig;
  readonly logger: ApiLogger;
  readonly clock: Clock;
  readonly httpFetch: HttpFetch;
  readonly userSettings: UserSettingsDocument;
  readonly llamaServerHost: LlamaServerHost;
  readonly runtimeProcess: RuntimeProcess;
  readonly runtimeConfig: RuntimeConfigStore;
  readonly modelScanner: ModelScanner;
  readonly directoryPicker: DirectoryPicker;
  readonly chatCompletionClient: ChatCompletionClient;
  readonly characterCards: CharacterCardStore;
  readonly characterAvatars: CharacterAvatarStore;
  readonly lorebookStore: LorebookStore;
  readonly scenarioStore: ScenarioStore;
  readonly libraryPromptStore: LibraryPromptStore;
  readonly chatRepository: ChatTranscriptStore & ChatAttachmentStore & ChatIndexSource;
  readonly chatIndex: ChatIndex;
  readonly generationJobs: GenerationJobRegistry;
  readonly tokenCounter: TargetedTokenCounter;
  readonly visionProbe: VisionProbe;
  readonly worldNotesTimers: UpdaterTimers;
  readonly worldNotesUpdateTiming: WorldNotesUpdateTiming;
}

const WORLD_NOTES_UPDATE_TIMING: WorldNotesUpdateTiming = {
  resumeDelayMs: 1_500,
  silenceTimeoutMs: 5 * 60 * 1_000,
};

export type ApiDependencyOverrides = Partial<Omit<ApiDependencies, 'config'>>;

export function createApiDependencies(config: ApiConfig, overrides: ApiDependencyOverrides = {}): ApiDependencies {
  const clock = overrides.clock ?? systemClock;
  const httpFetch = overrides.httpFetch ?? globalHttpFetch;
  const logger = overrides.logger ?? createApiLogger(config.logLevel);
  const userSettings =
    overrides.userSettings ??
    new UserSettingsFile({
      filePath: path.join(config.dataRoot, 'user-settings.json'),
      logger,
      queue: createSerialQueue(),
    });
  const llamaServerLogPath = path.join(config.dataRoot, 'logs', 'llm-server.log');
  const llamaServerHost =
    overrides.llamaServerHost ??
    createNodeLlamaServerHost({
      commandRunner: nodeCommandRunner,
      httpFetch,
      logFilePath: llamaServerLogPath,
      platform: process.platform,
    });
  const runtimeProcess =
    overrides.runtimeProcess ??
    new LlmProcessManager({
      binaryLocator: createLlamaServerBinaryLocator({ projectRoot: config.projectRoot }),
      host: llamaServerHost,
      logger,
      logTail: createRuntimeLogTail({ filePath: llamaServerLogPath }),
      platform: process.platform,
      processRecord: createRuntimeProcessRecordFile({
        filePath: path.join(config.dataRoot, '.llm-server.json'),
        logger,
        queue: createSerialQueue(),
      }),
      projectRoot: config.projectRoot,
    });
  const runtimeConfig =
    overrides.runtimeConfig ??
    new RuntimeConfigRepository({
      dataRoot: config.dataRoot,
      defaultModelsDir: () => runtimeProcess.getEngineInfo().defaultModelsDir,
      document: userSettings,
      logger,
    });
  const modelScanner = overrides.modelScanner ?? new ModelDirectoryScanner({ clock, logger });
  const charactersDirectory = path.join(config.dataRoot, 'characters');
  const chatRepository =
    overrides.chatRepository ??
    new FileChatRepository({
      chatsDirectory: path.join(config.dataRoot, 'chats', '_no_character_'),
      logger,
      writeQueue: createKeyedSerialQueue(),
    });

  return {
    config,
    logger,
    clock,
    httpFetch,
    userSettings,
    llamaServerHost,
    runtimeProcess,
    runtimeConfig,
    modelScanner,
    directoryPicker:
      overrides.directoryPicker ??
      createNativeDirectoryPicker({ commandRunner: nodeCommandRunner, platform: process.platform }),
    chatCompletionClient: overrides.chatCompletionClient ?? new ProviderChatCompletionClient({ httpFetch, logger }),
    characterCards:
      overrides.characterCards ??
      createFileCharacterCardStore({
        clock,
        directory: charactersDirectory,
        logger,
        writeQueue: createKeyedSerialQueue(),
      }),
    characterAvatars:
      overrides.characterAvatars ?? createFileCharacterAvatarStore({ directory: charactersDirectory, logger }),
    lorebookStore:
      overrides.lorebookStore ??
      createFileLorebookStore({
        clock,
        directory: path.join(config.dataRoot, 'worlds'),
        logger,
        writeQueue: createKeyedSerialQueue(),
      }),
    scenarioStore:
      overrides.scenarioStore ??
      createFileScenarioStore({
        clock,
        directory: path.join(config.dataRoot, 'scenarios'),
        logger,
        writeQueue: createKeyedSerialQueue(),
      }),
    libraryPromptStore:
      overrides.libraryPromptStore ??
      createFileLibraryPromptStore({ directory: path.join(config.dataRoot, 'prompts'), logger }),
    chatRepository,
    chatIndex:
      overrides.chatIndex ??
      new InMemoryChatIndex({ source: chatRepository, logger, refreshQueue: createSerialQueue() }),
    generationJobs:
      overrides.generationJobs ??
      new InMemoryGenerationJobRegistry({ clock, describeFailure: (error) => apiProblems.map(error), logger }),
    tokenCounter: overrides.tokenCounter ?? new ProviderTokenCounter({ clock, httpFetch }),
    visionProbe: overrides.visionProbe ?? new ProviderVisionProbe({ clock, httpFetch, logger }),
    worldNotesTimers: overrides.worldNotesTimers ?? systemUpdaterTimers,
    worldNotesUpdateTiming: overrides.worldNotesUpdateTiming ?? WORLD_NOTES_UPDATE_TIMING,
  };
}
