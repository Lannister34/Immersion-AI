import type { FastifyPluginAsync } from 'fastify';

import type { LogPort } from '../../platform/logging/log-port.js';
import type { ChatCompletionClient } from './application/chat-completion-client.js';
import type { ForegroundCompletionSource } from './application/foreground-completion-listener.js';
import { updateWorldNotesFromModel } from './application/update-world-notes-from-model.js';
import { worldNotesUpdateFailureMessage } from './application/world-notes-update-failure.js';
import type { WorldNotesUpdateStatusFeed } from './application/world-notes-updater.js';
import {
  InMemoryWorldNotesUpdater,
  type WorldNotesUpdateTiming,
} from './infrastructure/in-memory-world-notes-updater.js';
import type { UpdaterTimers } from './infrastructure/updater-timers.js';
import { createGenerationRoutes, type GenerationRoutesDependencies } from './interface/http/routes.js';

export interface GenerationModuleDependencies extends Omit<GenerationRoutesDependencies, 'worldNotes'> {
  readonly backgroundChatCompletionClient: ChatCompletionClient;
  readonly foregroundCompletions: ForegroundCompletionSource;
  readonly logger: LogPort;
  readonly worldNotesTimers: UpdaterTimers;
  readonly worldNotesUpdateTiming: WorldNotesUpdateTiming;
}

export interface GenerationModule {
  readonly routes: FastifyPluginAsync;
  readonly worldNotesUpdates: WorldNotesUpdateStatusFeed;
  close(): Promise<void>;
}

export function createGenerationModule(dependencies: GenerationModuleDependencies): GenerationModule {
  const worldNotes = new InMemoryWorldNotesUpdater({
    classifyFailure: worldNotesUpdateFailureMessage,
    clock: dependencies.clock,
    logger: dependencies.logger,
    runUpdate: (chatId, request) => updateWorldNotesFromModel(chatId, dependencies, request),
    timers: dependencies.worldNotesTimers,
    timing: dependencies.worldNotesUpdateTiming,
  });
  const unsubscribeForeground = dependencies.foregroundCompletions.subscribe(worldNotes);

  return {
    routes: createGenerationRoutes({ ...dependencies, worldNotes }),
    worldNotesUpdates: worldNotes,
    close(): Promise<void> {
      unsubscribeForeground();
      worldNotes.close();
      dependencies.generationJobs.close();

      return Promise.resolve();
    },
  };
}
