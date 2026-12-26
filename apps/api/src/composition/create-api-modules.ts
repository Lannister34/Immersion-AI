import { type CharactersModule, createCharactersModule } from '../modules/characters/index.js';
import { type ChatsModule, createChatsModule } from '../modules/chats/index.js';
import {
  bindTokenizeTarget,
  createGenerationModule,
  type GenerationModule,
  InFlightChatCompletionClient,
} from '../modules/generation/index.js';
import { createLorebooksModule, type LorebooksModule } from '../modules/lorebooks/index.js';
import { createOpenAiCompatModule, type OpenAiCompatModule } from '../modules/openai-compat/index.js';
import { createPromptLibraryModule, type PromptLibraryModule } from '../modules/prompt-library/index.js';
import { createPromptingModule, type PromptingModule } from '../modules/prompting/index.js';
import { createProvidersModule, type ProvidersModule } from '../modules/providers/index.js';
import { createRuntimeModule, type RuntimeModule } from '../modules/runtime/index.js';
import { createScenariosModule, type ScenariosModule } from '../modules/scenarios/index.js';
import { createSettingsModule, type SettingsModule } from '../modules/settings/index.js';
import { createSystemModule, type SystemModule } from '../modules/system/index.js';
import type { ApiDependencies } from './api-dependencies.js';

export interface ApiModules {
  readonly system: SystemModule;
  readonly characters: CharactersModule;
  readonly providers: ProvidersModule;
  readonly runtime: RuntimeModule;
  readonly settings: SettingsModule;
  readonly lorebooks: LorebooksModule;
  readonly scenarios: ScenariosModule;
  readonly promptLibrary: PromptLibraryModule;
  readonly prompting: PromptingModule;
  readonly chats: ChatsModule;
  readonly generation: GenerationModule;
  readonly openAiCompat: OpenAiCompatModule;
}

export function createApiModules(dependencies: ApiDependencies): ApiModules {
  const {
    characterAvatars,
    characterCards,
    chatIndex,
    chatRepository,
    clock,
    config,
    directoryPicker,
    generationJobs,
    httpFetch,
    logger,
    libraryPromptStore,
    lorebookStore,
    modelScanner,
    runtimeConfig,
    runtimeProcess,
    scenarioStore,
    userSettings,
    visionProbe,
    worldNotesTimers,
    worldNotesUpdateTiming,
  } = dependencies;
  const trackedCompletions = new InFlightChatCompletionClient(dependencies.chatCompletionClient);
  const settings = createSettingsModule({ logger, userSettings });
  const runtime = createRuntimeModule({
    directoryPicker,
    generationActivity: {
      hasActiveGeneration: () => trackedCompletions.hasInFlightCompletion() || generationJobs.hasActiveJob(),
    },
    launchContext: {
      contextSizeForModel: (modelName) => settings.resolveSamplerPresetForModel(modelName).preset.maxContextLength,
    },
    logger,
    modelScanner,
    runtimeConfig,
    runtimeProcess,
  });
  const providers = createProvidersModule({
    httpFetch,
    logger,
    runtimeEndpoint: { getRunningEndpoint: () => runtime.getRunningRuntimeEndpoint() },
    settingsDocument: userSettings,
  });
  const tokenCounter = bindTokenizeTarget({
    counter: dependencies.tokenCounter,
    log: logger,
    resolveTarget: () => providers.resolveTokenizeTarget(),
  });
  const characters = createCharactersModule({ characterAvatars, characterCards, chatStats: chatIndex, clock, logger });
  const lorebooks = createLorebooksModule({ lorebookStore });
  const scenarios = createScenariosModule({ clock, scenarioStore });
  const promptLibrary = createPromptLibraryModule({ clock, libraryPromptStore });
  const prompting = createPromptingModule({
    characters,
    lorebooks,
    scenarios,
    settings,
  });
  const chats = createChatsModule({
    chatAttachmentStore: chatRepository,
    chatRepository,
    clock,
    chatIndex,
    characters,
    libraryPrompts: promptLibrary,
    scenarios,
    profile: settings,
    samplerPresets: settings,
    logger,
  });

  return {
    system: createSystemModule({ clock, webPort: config.webPort }),
    characters,
    lorebooks,
    scenarios,
    promptLibrary,
    providers,
    runtime,
    settings,
    prompting,
    chats,
    generation: createGenerationModule({
      backgroundChatCompletionClient: dependencies.chatCompletionClient,
      chatCompletionClient: trackedCompletions,
      chats,
      clock,
      foregroundCompletions: trackedCompletions,
      generationJobs,
      logger,
      tokenCounter,
      visionProbe,
      prompting,
      providers,
      runtime,
      settings,
      worldNotesTimers,
      worldNotesUpdateTiming,
    }),
    openAiCompat: createOpenAiCompatModule({
      chatCompletionClient: trackedCompletions,
      chatCompletionsBodyLimitMebibytes: config.openAiCompatBodyLimitMebibytes,
      clock,
      providers,
      settings: {
        resolveSamplerPresetForModel: (modelName) => settings.resolveSamplerPresetForModel(modelName).preset,
      },
      tokenCounter,
    }),
  };
}
