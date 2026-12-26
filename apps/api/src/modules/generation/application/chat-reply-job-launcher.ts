import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type StartChatReplyGenerationJobResponse,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';

import type { ChatReplyGenerationJobRunnerInput, GenerationJobRegistry } from './generation-job-registry.js';

export interface ChatReplyJobSpec {
  readonly chatId: string;
  prepare(): Promise<ChatSessionDto>;
  complete(session: ChatSessionDto, run: ChatReplyGenerationJobRunnerInput): Promise<ChatSessionDto>;
}

export async function launchChatReplyJob(
  registry: Pick<GenerationJobRegistry, 'createChatReplyJob' | 'fail' | 'runChatReplyJob'>,
  spec: ChatReplyJobSpec,
): Promise<StartChatReplyGenerationJobResponse> {
  const job = registry.createChatReplyJob({ chatId: spec.chatId });
  let session: ChatSessionDto;

  try {
    session = await spec.prepare();
  } catch (error) {
    registry.fail(job.id, error);
    throw error;
  }

  registry.runChatReplyJob(job.id, (run) => spec.complete(session, run));

  return StartChatReplyGenerationJobResponseSchema.parse({ job, session });
}
