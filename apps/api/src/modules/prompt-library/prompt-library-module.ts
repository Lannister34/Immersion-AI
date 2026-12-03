import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import type { FastifyPluginAsync } from 'fastify';

import { getLibraryPrompt } from './application/get-library-prompt.js';
import { createPromptLibraryRoutes, type PromptLibraryRoutesDependencies } from './interface/http/routes.js';

export type PromptLibraryModuleDependencies = PromptLibraryRoutesDependencies;

export interface PromptLibraryModule {
  readonly routes: FastifyPluginAsync;
  getLibraryPrompt(promptId: string): Promise<LibraryPromptDetailDto>;
}

export function createPromptLibraryModule(dependencies: PromptLibraryModuleDependencies): PromptLibraryModule {
  return {
    routes: createPromptLibraryRoutes(dependencies),
    getLibraryPrompt: (promptId) => getLibraryPrompt(promptId, dependencies),
  };
}
