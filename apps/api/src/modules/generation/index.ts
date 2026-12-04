export const generationModuleId = 'generation' as const;

export type {
  ChatCompletionClient,
  ChatCompletionEndpoint,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatCompletionSamplingOptions,
} from './application/chat-completion-client.js';
export { ProviderGenerationError } from './application/generation-errors.js';
export type { GenerationJobRegistry } from './application/generation-job-registry.js';
export type {
  AssistantMessageContinuation,
  ChatAttachmentReference,
  ChatMessageAppend,
  ChatSessionPort,
  ChatTitleUpdate,
} from './application/generation-ports.js';
export type {
  WorldNotesUpdateStatusFeed,
  WorldNotesUpdateStatusListener,
} from './application/world-notes-updater.js';
export {
  createGenerationModule,
  type GenerationModule,
  type GenerationModuleDependencies,
} from './generation-module.js';
export { InFlightChatCompletionClient } from './infrastructure/in-flight-chat-completion-client.js';
export { InMemoryGenerationJobRegistry } from './infrastructure/in-memory-generation-job-registry.js';
export type { WorldNotesUpdateTiming } from './infrastructure/in-memory-world-notes-updater.js';
export { createChatCompletionClient } from './infrastructure/provider-clients/create-chat-completion-client.js';
export { ProviderTokenCounter, type TokenizeTarget } from './infrastructure/provider-clients/token-counter.js';
export { systemUpdaterTimers, type UpdaterTimers } from './infrastructure/updater-timers.js';
export { generationProblems } from './interface/http/generation-problems.js';
