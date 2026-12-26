import { randomUUID } from 'node:crypto';

import type { ChatSummaryDto } from '@immersion/contracts/chats';

import type { Clock } from '../../../platform/clock/clock.js';
import { projectChatTitle } from '../domain/chat-session-projection.js';
import { forkChatTranscript } from '../domain/fork-chat-transcript.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';

export interface BranchChatCommand {
  sourceChatId: string;
  throughIndex: number;
  title?: string;
}

export interface BranchChatDependencies {
  readonly clock: Clock;
  readonly transcripts: Pick<ChatTranscriptStore, 'fork'>;
}

const BRANCH_TITLE_SUFFIX = ' (ветка)';

function deriveBranchTitle(sourceTitle: string, requestedTitle?: string) {
  const trimmed = requestedTitle?.trim();
  if (trimmed && trimmed.length > 0) {
    return trimmed;
  }

  const baseTitle = sourceTitle.trim();
  if (!baseTitle) {
    return 'Новая ветка';
  }
  if (baseTitle.endsWith(BRANCH_TITLE_SUFFIX)) {
    return baseTitle;
  }
  return `${baseTitle}${BRANCH_TITLE_SUFFIX}`;
}

export async function branchChat(
  { sourceChatId, throughIndex, title }: BranchChatCommand,
  { clock, transcripts }: BranchChatDependencies,
): Promise<ChatSummaryDto> {
  const createdAt = clock.now().toISOString();
  const newChatId = randomUUID();
  const summary = await transcripts.fork(sourceChatId, (source) =>
    forkChatTranscript(source, {
      createdAt,
      newChatId,
      throughIndex,
      title: deriveBranchTitle(projectChatTitle(source), title),
    }),
  );

  return toChatSummaryDto(summary);
}
