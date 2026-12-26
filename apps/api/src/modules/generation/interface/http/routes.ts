import {
  ChatReplyPromptPreviewCommandSchema,
  ChatReplyPromptPreviewResponseSchema,
  GenerateCharacterAvatarPromptCommandSchema,
  GenerateCharacterDraftCommandSchema,
  GenerateCharacterFieldCommandSchema,
  GenerateChatTitleCommandSchema,
  GenerateFirstMessageCommandSchema,
  GenerateLorebookDraftCommandSchema,
  GenerateScenarioDraftCommandSchema,
  GenerateScenarioFirstMessageCommandSchema,
  type GenerationJobEvent,
  GenerationJobEventSchema,
  GenerationJobResponseSchema,
  ListGenerationJobsResponseSchema,
  RegenerateChatReplyCommandSchema,
  StartChatReplyGenerationCommandSchema,
  WorldNotesUpdateStatusResponseSchema,
} from '@immersion/contracts/generation';
import type { FastifyPluginAsync } from 'fastify';

import type { Clock } from '../../../../platform/clock/clock.js';
import { clientDisconnectSignal } from '../../../../platform/http/client-disconnect-signal.js';
import { parseRequest } from '../../../../platform/http/parse-request.js';
import { openSseStream, type SseStream } from '../../../../platform/http/sse-stream.js';
import type { LogPort } from '../../../../platform/logging/log-port.js';
import type { TokenCounter } from '../../../prompting/index.js';
import type { ChatCompletionClient } from '../../application/chat-completion-client.js';
import { generateCharacterAvatarPrompt } from '../../application/generate-character-avatar-prompt.js';
import { generateCharacterDraft } from '../../application/generate-character-draft.js';
import { generateCharacterField } from '../../application/generate-character-field.js';
import { generateChatReply } from '../../application/generate-chat-reply.js';
import { generateChatTitle } from '../../application/generate-chat-title.js';
import { generateFirstMessage } from '../../application/generate-first-message.js';
import { generateLorebookDraft } from '../../application/generate-lorebook-draft.js';
import { generateScenarioDraft } from '../../application/generate-scenario-draft.js';
import { generateScenarioFirstMessage } from '../../application/generate-scenario-first-message.js';
import { GenerationJobNotFoundError } from '../../application/generation-errors.js';
import type { GenerationJobRegistry } from '../../application/generation-job-registry.js';
import type {
  ChatSessionPort,
  GenerationSettingsSource,
  PromptPlanPort,
  ProviderEndpointResolver,
  ProviderStatusSource,
  RuntimeEndpointSource,
  VisionSupportProbe,
} from '../../application/generation-ports.js';
import { getGenerationReadiness } from '../../application/get-generation-readiness.js';
import { previewChatReplyPrompt } from '../../application/preview-chat-reply-prompt.js';
import { refreshWorldNotes } from '../../application/refresh-world-notes.js';
import { regenerateChatReplyJob } from '../../application/regenerate-chat-reply-job.js';
import { startChatReplyGenerationJob } from '../../application/start-chat-reply-generation-job.js';
import type { WorldNotesUpdater } from '../../application/world-notes-updater.js';
import {
  GenerationJobRouteParamsSchema,
  GenerationJobsQuerySchema,
  WorldNotesRouteParamsSchema,
} from './request-schemas.js';

const JOB_EVENTS_HEARTBEAT_MS = 15_000;

function sendJobEvent(stream: SseStream, event: GenerationJobEvent) {
  const parsedEvent = GenerationJobEventSchema.parse(event);

  stream.send({ data: JSON.stringify(parsedEvent), event: parsedEvent.type });
}

export interface GenerationRoutesDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly chats: ChatSessionPort;
  readonly clock: Clock;
  readonly generationJobs: GenerationJobRegistry;
  readonly logger: LogPort;
  readonly prompting: PromptPlanPort;
  readonly providers: ProviderEndpointResolver & ProviderStatusSource;
  readonly runtime: RuntimeEndpointSource;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
  readonly visionProbe: VisionSupportProbe;
  readonly worldNotes: WorldNotesUpdater;
}

export function createGenerationRoutes(dependencies: GenerationRoutesDependencies): FastifyPluginAsync {
  const { generationJobs } = dependencies;

  return async (app) => {
    app.get('/readiness', async () => getGenerationReadiness(dependencies));

    app.post('/chat-reply-preview', async (request, reply) => {
      const command = parseRequest(ChatReplyPromptPreviewCommandSchema, request.body);

      return ChatReplyPromptPreviewResponseSchema.parse(
        await previewChatReplyPrompt(command, dependencies, { signal: clientDisconnectSignal(reply.raw) }),
      );
    });

    app.post('/chat-reply', async (request, reply) => {
      const command = parseRequest(StartChatReplyGenerationCommandSchema, request.body);

      return generateChatReply(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/chat-title', async (request, reply) => {
      const command = parseRequest(GenerateChatTitleCommandSchema, request.body);

      return generateChatTitle(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/first-message', async (request, reply) => {
      const command = parseRequest(GenerateFirstMessageCommandSchema, request.body);

      return generateFirstMessage(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/character', async (request, reply) => {
      const command = parseRequest(GenerateCharacterDraftCommandSchema, request.body);

      return generateCharacterDraft(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/character-field', async (request, reply) => {
      const command = parseRequest(GenerateCharacterFieldCommandSchema, request.body);

      return generateCharacterField(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/character-avatar-prompt', async (request, reply) => {
      const command = parseRequest(GenerateCharacterAvatarPromptCommandSchema, request.body);

      return generateCharacterAvatarPrompt(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/scenario', async (request, reply) => {
      const command = parseRequest(GenerateScenarioDraftCommandSchema, request.body);

      return generateScenarioDraft(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/scenario-first-message', async (request, reply) => {
      const command = parseRequest(GenerateScenarioFirstMessageCommandSchema, request.body);

      return generateScenarioFirstMessage(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/lorebook', async (request, reply) => {
      const command = parseRequest(GenerateLorebookDraftCommandSchema, request.body);

      return generateLorebookDraft(command, dependencies, { signal: clientDisconnectSignal(reply.raw) });
    });

    app.post('/chat-reply-jobs', async (request, reply) => {
      const command = parseRequest(StartChatReplyGenerationCommandSchema, request.body);
      const response = await startChatReplyGenerationJob(command, dependencies);

      return reply.status(202).send(response);
    });

    app.post('/chat-reply-jobs/regenerate', async (request, reply) => {
      const command = parseRequest(RegenerateChatReplyCommandSchema, request.body);
      const response = await regenerateChatReplyJob(command, dependencies);

      return reply.status(202).send(response);
    });

    app.get('/world-notes/:chatId', async (request) => {
      const { chatId } = parseRequest(WorldNotesRouteParamsSchema, request.params);

      return WorldNotesUpdateStatusResponseSchema.parse({ status: dependencies.worldNotes.getStatus(chatId) });
    });

    app.post('/world-notes/:chatId/refresh', async (request, reply) => {
      const { chatId } = parseRequest(WorldNotesRouteParamsSchema, request.params);
      const response = await refreshWorldNotes(chatId, dependencies);

      return reply.status(202).send(WorldNotesUpdateStatusResponseSchema.parse(response));
    });

    app.get('/jobs', async (request) => {
      const query = parseRequest(GenerationJobsQuerySchema, request.query);

      return ListGenerationJobsResponseSchema.parse({
        items: generationJobs.list(query.chatId ? { chatId: query.chatId } : {}),
      });
    });

    app.get('/jobs/:jobId', async (request) => {
      const { jobId } = parseRequest(GenerationJobRouteParamsSchema, request.params);
      const job = generationJobs.get(jobId);

      if (!job) {
        throw new GenerationJobNotFoundError(jobId);
      }

      return GenerationJobResponseSchema.parse({
        job,
      });
    });

    app.post('/jobs/:jobId/cancel', async (request) => {
      const { jobId } = parseRequest(GenerationJobRouteParamsSchema, request.params);
      const job = generationJobs.cancel(jobId);

      if (!job) {
        throw new GenerationJobNotFoundError(jobId);
      }

      return GenerationJobResponseSchema.parse({
        job,
      });
    });

    app.get('/jobs/:jobId/events', async (request, reply) => {
      const { jobId } = parseRequest(GenerationJobRouteParamsSchema, request.params);
      const job = generationJobs.get(jobId);

      if (!job) {
        throw new GenerationJobNotFoundError(jobId);
      }

      const stream = openSseStream(reply, { heartbeatMs: JOB_EVENTS_HEARTBEAT_MS });
      const sendEvent = (event: GenerationJobEvent) => {
        try {
          sendJobEvent(stream, event);
        } catch (error) {
          request.log.warn({ err: error }, 'Failed to write generation job event; closing stream');
          stream.close();
        }
      };

      sendEvent({ job, type: 'generation.job.snapshot' });
      stream.onClose(generationJobs.subscribe(jobId, sendEvent));
    });
  };
}
