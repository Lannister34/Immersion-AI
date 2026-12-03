import {
  CreateLibraryPromptCommandSchema,
  LibraryPromptDetailResponseSchema,
  UpdateLibraryPromptCommandSchema,
} from '@immersion/contracts/prompt-library';
import type { FastifyPluginAsync } from 'fastify';

import type { Clock } from '../../../../platform/clock/clock.js';
import { parseRequest } from '../../../../platform/http/parse-request.js';
import { deleteLibraryPrompt } from '../../application/delete-library-prompt.js';
import { getLibraryPrompt } from '../../application/get-library-prompt.js';
import type { LibraryPromptStore } from '../../application/library-prompt-store.js';
import { listLibraryPrompts } from '../../application/list-library-prompts.js';
import { createLibraryPrompt, updateLibraryPrompt } from '../../application/save-library-prompt.js';
import { LibraryPromptRouteParamsSchema } from './request-schemas.js';

export interface PromptLibraryRoutesDependencies {
  readonly clock: Clock;
  readonly libraryPromptStore: LibraryPromptStore;
}

export function createPromptLibraryRoutes(dependencies: PromptLibraryRoutesDependencies): FastifyPluginAsync {
  return async (app) => {
    app.get('/', async () => listLibraryPrompts(dependencies));

    app.post('/', async (request, reply) => {
      const command = parseRequest(CreateLibraryPromptCommandSchema, request.body);
      const prompt = await createLibraryPrompt(command, dependencies);

      return reply.status(201).send(LibraryPromptDetailResponseSchema.parse({ prompt }));
    });

    app.get('/:promptId', async (request) => {
      const { promptId } = parseRequest(LibraryPromptRouteParamsSchema, request.params);
      const prompt = await getLibraryPrompt(promptId, dependencies);

      return LibraryPromptDetailResponseSchema.parse({ prompt });
    });

    app.put('/:promptId', async (request) => {
      const { promptId } = parseRequest(LibraryPromptRouteParamsSchema, request.params);
      const command = parseRequest(UpdateLibraryPromptCommandSchema, request.body);
      const prompt = await updateLibraryPrompt(promptId, command, dependencies);

      return LibraryPromptDetailResponseSchema.parse({ prompt });
    });

    app.delete('/:promptId', async (request, reply) => {
      const { promptId } = parseRequest(LibraryPromptRouteParamsSchema, request.params);
      await deleteLibraryPrompt(promptId, dependencies);

      return reply.status(204).send();
    });
  };
}
