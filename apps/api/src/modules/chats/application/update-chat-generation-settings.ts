import {
  type UpdateChatGenerationSettingsCommand,
  type UpdateChatGenerationSettingsResponse,
  UpdateChatGenerationSettingsResponseSchema,
} from '@immersion/contracts/chats';
import {
  assertWritablePromptTemplate,
  type ReplyBudgetSettings,
  replyLimitExceedsContext,
} from '@immersion/domain/prompting';

import type { Clock } from '../../../platform/clock/clock.js';
import { ReplyLimitExceedsContextError } from '../../settings/index.js';
import { InvalidChatGenerationSettingsError } from '../domain/chat-errors.js';
import type { ChatGenerationSettingsRecord } from '../domain/chat-records.js';
import { setTranscriptGenerationSettings, touchTranscript } from '../domain/transcript-header-edits.js';
import { toChatSessionResponse } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource, SamplerPresetReader } from './chats-ports.js';

function impossibleReplyBudget(
  sampling: UpdateChatGenerationSettingsCommand['sampling'],
  chatPreset: ReplyBudgetSettings | null,
): ReplyBudgetSettings | null {
  if (sampling.maxContextLength === null && sampling.maxTokens === null) {
    return null;
  }

  const maxContextLength = sampling.maxContextLength ?? chatPreset?.maxContextLength ?? null;
  const maxTokens = sampling.maxTokens ?? chatPreset?.maxTokens ?? null;

  if (maxContextLength === null || maxTokens === null) {
    return null;
  }

  const settings = { maxContextLength, maxTokens };

  return replyLimitExceedsContext(settings) ? settings : null;
}

function keepsReplyBudgetFields(current: ChatGenerationSettingsRecord, next: ChatGenerationSettingsRecord): boolean {
  return (
    current.samplerPresetId === next.samplerPresetId &&
    current.sampling.maxContextLength === next.sampling.maxContextLength &&
    current.sampling.maxTokens === next.sampling.maxTokens
  );
}

function toChatGenerationSettingsRecord(command: UpdateChatGenerationSettingsCommand): ChatGenerationSettingsRecord {
  return {
    additionalInstructions: command.additionalInstructions,
    samplerPresetId: command.samplerPresetId,
    sampling: {
      contextTrimStrategy: command.sampling.contextTrimStrategy,
      maxContextLength: command.sampling.maxContextLength,
      maxTokens: command.sampling.maxTokens,
      minP: command.sampling.minP,
      presencePenalty: command.sampling.presencePenalty,
      repeatPenalty: command.sampling.repeatPenalty,
      repeatPenaltyRange: command.sampling.repeatPenaltyRange,
      temperature: command.sampling.temperature,
      topK: command.sampling.topK,
      topP: command.sampling.topP,
    },
    systemPrompt: command.systemPrompt,
    systemPromptOrigin: command.systemPrompt === null ? null : command.systemPromptOrigin,
  };
}

export interface UpdateChatGenerationSettingsInput {
  chatId: string;
  settings: UpdateChatGenerationSettingsCommand;
}

export interface UpdateChatGenerationSettingsDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly samplerPresets: SamplerPresetReader;
  readonly transcripts: Pick<ChatTranscriptStore, 'mutate'>;
}

export async function updateChatGenerationSettings(
  { chatId, settings: command }: UpdateChatGenerationSettingsInput,
  { clock, profile, samplerPresets, transcripts }: UpdateChatGenerationSettingsDependencies,
): Promise<UpdateChatGenerationSettingsResponse> {
  const { samplerPresetId } = command;
  const chatPreset = samplerPresetId === null ? null : samplerPresets.findSamplerPreset(samplerPresetId);
  const unknownPresetId = chatPreset === null ? samplerPresetId : null;
  const impossibleBudget = impossibleReplyBudget(command.sampling, chatPreset);
  const nextSettings = toChatGenerationSettingsRecord(command);
  const updatedAt = clock.now().toISOString();
  const session = await transcripts.mutate(chatId, (transcript) => {
    const current = transcript.header.generationSettings;

    if (unknownPresetId !== null && unknownPresetId !== current.samplerPresetId) {
      throw new InvalidChatGenerationSettingsError(`Предустановка не найдена: ${unknownPresetId}`);
    }
    if (impossibleBudget && !keepsReplyBudgetFields(current, nextSettings)) {
      throw new ReplyLimitExceedsContextError(impossibleBudget);
    }
    assertWritablePromptTemplate({
      field: 'chat-system-prompt',
      stored: current.systemPrompt,
      template: nextSettings.systemPrompt ?? '',
    });

    return touchTranscript(setTranscriptGenerationSettings(transcript, nextSettings), updatedAt);
  });

  return UpdateChatGenerationSettingsResponseSchema.parse(toChatSessionResponse(session, profile));
}
