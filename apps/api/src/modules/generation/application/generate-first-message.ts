import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type GenerateFirstMessageCommand,
  type GenerateFirstMessageResponse,
  GenerateFirstMessageResponseSchema,
} from '@immersion/contracts/generation';
import type { ResponseLanguage } from '@immersion/contracts/settings';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatNotFoundError, ChatTranscriptChangedError, transcriptPreconditionOf } from '../../chats/index.js';
import type { TokenCounter } from '../../prompting/index.js';
import { assertPromptFitsContext } from './assert-prompt-fits-context.js';
import { attachPromptImages } from './attach-prompt-images.js';
import type { ChatCompletionClient } from './chat-completion-client.js';
import { ChatNotEmptyError } from './generation-errors.js';
import type {
  ChatSessionPort,
  GenerationOptions,
  GenerationSettingsSource,
  PromptPlanPort,
  ProviderEndpointResolver,
} from './generation-ports.js';

export interface GenerateFirstMessageDependencies {
  readonly chatCompletionClient: ChatCompletionClient;
  readonly chats: Pick<ChatSessionPort, 'appendChatMessages' | 'getChatSession' | 'readChatAttachmentDataUrl'>;
  readonly clock: Clock;
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly providers: ProviderEndpointResolver;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
}

interface OpeningLanguageSentences {
  readonly characterChat: string;
  readonly freeChat: string | null;
}

const OPENING_LANGUAGE_SENTENCES: Record<ResponseLanguage, OpeningLanguageSentences> = {
  en: { characterChat: 'Write it in English.', freeChat: 'Write it in English.' },
  none: {
    characterChat: 'Write it in the same language as the character and scenario description.',
    freeChat: null,
  },
  ru: { characterChat: 'Write it in Russian.', freeChat: 'Write it in Russian.' },
};

function buildOpeningInstruction(
  session: ChatSessionDto,
  characterName: string | null,
  responseLanguage: ResponseLanguage,
): string {
  const sentences =
    characterName !== null
      ? [
          `Begin the role-play now. Write ${characterName}'s opening message to ${session.userName}: set the scene in character and invite a response.`,
          'Write only the message itself, with no preamble or commentary.',
        ]
      : [
          'Start the conversation: write a short, friendly opening message that invites the user to talk.',
          'Write only the message itself, with no preamble or commentary.',
        ];
  const languageSentence =
    OPENING_LANGUAGE_SENTENCES[responseLanguage][characterName !== null ? 'characterChat' : 'freeChat'];

  if (languageSentence) {
    sentences.push(languageSentence);
  }

  return sentences.join(' ');
}

export async function generateFirstMessage(
  command: GenerateFirstMessageCommand,
  dependencies: GenerateFirstMessageDependencies,
  options: GenerationOptions = {},
): Promise<GenerateFirstMessageResponse> {
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  if (session.messages.length > 0) {
    throw new ChatNotEmptyError(command.chatId);
  }

  const endpoint = await dependencies.providers.resolveGenerationProviderEndpoint();
  const settings = dependencies.settings.getSettingsOverview();
  const characterContext = await dependencies.prompting.loadChatPromptContext(session);
  const generationPlan = await dependencies.prompting.resolveChatReplyGenerationPlan({
    character: characterContext.character,
    characterScenarioContent: characterContext.characterScenarioContent,
    lorebookSections: characterContext.lorebookSections,
    providerContextSize: endpoint.contextSize,
    providerModelName: endpoint.model,
    session,
    settings,
    signal: options.signal,
    tokenCounter: dependencies.tokenCounter,
    trailingUserInstruction: buildOpeningInstruction(
      session,
      characterContext.character?.name ?? null,
      settings.profile.responseLanguage,
    ),
  });
  assertPromptFitsContext(generationPlan);
  const completion = await dependencies.chatCompletionClient.completeChat({
    endpoint,
    maxTokens: generationPlan.providerRequest.maxTokens,
    messages: await attachPromptImages(
      command.chatId,
      generationPlan.providerRequest.messages,
      dependencies.chats,
      options,
    ),
    sampling: generationPlan.providerRequest.sampling,
    signal: options.signal,
  });
  let sessionAfterFirstMessage: ChatSessionDto;
  try {
    sessionAfterFirstMessage = await dependencies.chats.appendChatMessages(
      command.chatId,
      [
        {
          role: 'assistant',
          content: completion.content,
          createdAt: dependencies.clock.now().toISOString(),
          stoppedAtTokenLimit: completion.finishReason === 'length',
        },
      ],
      { expected: transcriptPreconditionOf(session.messages) },
    );
  } catch (error) {
    if (error instanceof ChatTranscriptChangedError) {
      throw new ChatNotEmptyError(command.chatId);
    }
    throw error;
  }

  return GenerateFirstMessageResponseSchema.parse({
    session: sessionAfterFirstMessage,
  });
}
