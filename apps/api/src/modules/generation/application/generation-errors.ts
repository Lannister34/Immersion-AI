export interface ProviderGenerationErrorOptions extends ErrorOptions {
  readonly explanation?: string;
}

export class ProviderGenerationError extends Error {
  readonly #explanation: string;

  constructor(
    message = 'Provider failed to generate a reply.',
    { explanation = message, ...options }: ProviderGenerationErrorOptions = {},
  ) {
    super(message, options);
    this.name = 'ProviderGenerationError';
    this.#explanation = explanation;
  }

  get explanation(): string {
    return this.#explanation;
  }
}

export class ProviderReplyTruncatedError extends ProviderGenerationError {
  constructor() {
    super('Ответ модели упёрся в лимит токенов и оборвался. Попробуйте ещё раз.');
    this.name = 'ProviderReplyTruncatedError';
  }
}

export class ProviderStreamIncompleteError extends ProviderGenerationError {
  constructor() {
    super('Модель прервала ответ до его завершения. Попробуйте ещё раз.');
    this.name = 'ProviderStreamIncompleteError';
  }
}

export class ProviderStreamMalformedError extends ProviderGenerationError {
  constructor() {
    super('Модель прислала повреждённый фрагмент ответа. Попробуйте ещё раз.');
    this.name = 'ProviderStreamMalformedError';
  }
}

export interface PromptExceedsContextDetails {
  readonly contextWindow: number;
  readonly fixedPromptTokens: number;
  readonly imageTokens: number;
  readonly maxTokens: number;
  readonly pendingContextSize: number | null;
  readonly promptBudget: number;
  readonly reason: 'reply-exceeds-context' | 'system-exceeds-budget';
}

function describePendingContext(pendingContextSize: number | null): string {
  if (pendingContextSize === null) {
    return '';
  }

  return ` Контекст ${pendingContextSize} из настроек чата ещё не применён: нажмите «Применить» во вкладке «Модель».`;
}

function describePromptExceedsContext(details: PromptExceedsContextDetails): string {
  const pending = describePendingContext(details.pendingContextSize);

  if (details.reason === 'reply-exceeds-context') {
    return `Лимит ответа (${details.maxTokens}) не меньше окна контекста (${details.contextWindow}): для истории чата не остаётся места. Уменьшите лимит ответа, выберите «Без лимита» или увеличьте контекст.${pending}`;
  }

  const imageShare = details.imageTokens > 0 ? `, из них изображения — примерно ${details.imageTokens}` : '';
  const reducible =
    details.imageTokens > 0
      ? 'лимит ответа, число изображений или системный промпт'
      : 'лимит ответа или системный промпт';

  return `Системный промпт и последнее сообщение (${details.fixedPromptTokens} токенов${imageShare}) не помещаются в бюджет промпта: окно контекста ${details.contextWindow} − лимит ответа ${details.maxTokens} = ${details.promptBudget}. Уменьшите ${reducible}, выберите «Без лимита» или увеличьте контекст.${pending}`;
}

export class PromptExceedsContextError extends Error {
  constructor(readonly details: PromptExceedsContextDetails) {
    super(describePromptExceedsContext(details));
    this.name = 'PromptExceedsContextError';
  }
}

export class ChatTranscriptEmptyError extends Error {
  constructor(readonly chatId: string) {
    super('В чате нет сообщений, по которым можно придумать название.');
    this.name = 'ChatTranscriptEmptyError';
  }
}

export class ChatNotEmptyError extends Error {
  constructor(readonly chatId: string) {
    super('В чате уже есть сообщения: первое сообщение генерируется только для пустого чата.');
    this.name = 'ChatNotEmptyError';
  }
}

export class NothingToContinueError extends Error {
  constructor(readonly chatId: string) {
    super('The last chat message must be a non-empty assistant reply to continue it.');
    this.name = 'NothingToContinueError';
  }
}

export class NothingToAnswerError extends Error {
  constructor(readonly chatId: string) {
    super('The last chat message must be a non-empty user message to answer it.');
    this.name = 'NothingToAnswerError';
  }
}

export class NoAssistantMessageToRegenerateError extends Error {
  constructor(chatId: string) {
    super(`Chat ${chatId} has no assistant message to regenerate.`);
    this.name = 'NoAssistantMessageToRegenerateError';
  }
}

export class GenerationJobNotFoundError extends Error {
  constructor(readonly jobId: string) {
    super(`Generation job not found: ${jobId}`);
    this.name = 'GenerationJobNotFoundError';
  }
}

export type UnsavedGeneration = 'continuation' | 'reply';

const NOT_SAVED_MESSAGES: Record<UnsavedGeneration, string> = {
  continuation: 'Чат изменился во время генерации — продолжение не было сохранено.',
  reply: 'Чат изменился во время генерации — ответ не был сохранён.',
};

export class ChatChangedDuringGenerationError extends Error {
  constructor(
    readonly chatId: string,
    readonly unsaved: UnsavedGeneration,
  ) {
    super(NOT_SAVED_MESSAGES[unsaved]);
    this.name = 'ChatChangedDuringGenerationError';
  }
}
