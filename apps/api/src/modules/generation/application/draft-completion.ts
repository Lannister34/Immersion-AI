import type { ProviderSamplingParameters } from '@immersion/contracts/settings';

import type { ChatCompletionRequest } from './chat-completion-client.js';
import {
  type DraftGenerationContext,
  type DraftPromptLanguage,
  resolveDraftGenerationContext,
} from './draft-generation-support.js';
import { ProviderGenerationError } from './generation-errors.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';
import { asJsonRecord, extractJsonFromModelOutput } from './model-json-output.js';
import { SKIP_THINKING_SERVER_EXTENSIONS } from './skip-thinking-server-extensions.js';

export interface DraftPrompt<TCommand> {
  readonly systemInstruction: string;
  userPrompt(command: TCommand, context: DraftGenerationContext): string;
}

export interface DraftCompletionSpec<TCommand> {
  readonly maxTokens: number;
  readonly prompts: Record<DraftPromptLanguage, DraftPrompt<TCommand>>;
  adjustSampling?(sampling: ProviderSamplingParameters, command: TCommand): ProviderSamplingParameters;
}

export interface JsonDraftCompletionSpec<TCommand> extends DraftCompletionSpec<TCommand> {
  readonly expectedOutput: string;
}

export interface DraftTextCompletion {
  readonly context: DraftGenerationContext;
  readonly text: string;
}

export interface JsonDraftCompletion {
  readonly context: DraftGenerationContext;
  readonly record: Record<string, unknown>;
}

async function requestDraft<TCommand>(
  spec: DraftCompletionSpec<TCommand>,
  command: TCommand,
  dependencies: DraftGenerationDependencies,
  requestOptions: Pick<ChatCompletionRequest, 'requireCompleteReply' | 'signal'>,
): Promise<DraftTextCompletion> {
  const context = await resolveDraftGenerationContext(dependencies);
  const prompt = spec.prompts[context.language];
  const completion = await dependencies.chatCompletionClient.completeChat({
    ...requestOptions,
    endpoint: context.endpoint,
    maxTokens: spec.maxTokens,
    messages: [
      { role: 'system', parts: [{ type: 'text', text: prompt.systemInstruction }] },
      { role: 'user', parts: [{ type: 'text', text: prompt.userPrompt(command, context) }] },
    ],
    sampling: spec.adjustSampling?.(context.sampling, command) ?? context.sampling,
    serverExtensions: SKIP_THINKING_SERVER_EXTENSIONS,
  });

  return { context, text: completion.content };
}

export function completeDraftText<TCommand>(
  spec: DraftCompletionSpec<TCommand>,
  command: TCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<DraftTextCompletion> {
  return requestDraft(spec, command, dependencies, { signal: options.signal });
}

export async function completeJsonDraft<TCommand>(
  spec: JsonDraftCompletionSpec<TCommand>,
  command: TCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<JsonDraftCompletion> {
  const { context, text } = await requestDraft(spec, command, dependencies, {
    requireCompleteReply: true,
    signal: options.signal,
  });

  return { context, record: asJsonRecord(extractJsonFromModelOutput(text), spec.expectedOutput) };
}

export function requireDraftText(value: string, emptyOutput: string): string {
  if (value.trim().length === 0) {
    throw new ProviderGenerationError(`Модель вернула ${emptyOutput}. Попробуйте ещё раз.`);
  }

  return value;
}
