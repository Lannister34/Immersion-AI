import type { ChatMessageRole } from '@immersion/contracts/chats';
import type { ReplyTokenLimit as ContractReplyTokenLimit } from '@immersion/contracts/fields';
import type {
  ChatReplyPromptPreviewRendererDiagnostics,
  ChatReplyPromptPreviewSource,
} from '@immersion/contracts/generation';
import type { ContextTrimStrategy, ResponseLanguage } from '@immersion/contracts/settings';
import type {
  ReplyTokenLimit as DomainReplyTokenLimit,
  PromptContextTrimStrategy,
  PromptResponseLanguage,
  PromptTemplateDiagnostics,
  PromptTemplateSourceKind,
  PromptTranscriptRole,
} from '@immersion/domain/prompting';
import { describe, expectTypeOf, it } from 'vitest';

import type { ChatReplyPromptRole } from './application/build-chat-reply-prompt.js';

describe('prompt types shared by the domain and the preview contract', () => {
  it('renderer diagnostics match the preview contract field for field', () => {
    expectTypeOf<PromptTemplateDiagnostics>().toEqualTypeOf<ChatReplyPromptPreviewRendererDiagnostics>();
  });

  it('prompt source kinds match the preview contract', () => {
    expectTypeOf<PromptTemplateSourceKind>().toEqualTypeOf<ChatReplyPromptPreviewSource['kind']>();
  });

  it('transcript and reply roles match the chat message roles', () => {
    expectTypeOf<PromptTranscriptRole>().toEqualTypeOf<ChatMessageRole>();
    expectTypeOf<ChatReplyPromptRole>().toEqualTypeOf<ChatMessageRole>();
  });

  it('the trim strategies match the sampler preset contract', () => {
    expectTypeOf<PromptContextTrimStrategy>().toEqualTypeOf<ContextTrimStrategy>();
  });

  it('the response languages match the settings contract', () => {
    expectTypeOf<PromptResponseLanguage>().toEqualTypeOf<ResponseLanguage>();
  });

  it('the reply token limit matches the contract: a token count or unlimited', () => {
    expectTypeOf<DomainReplyTokenLimit>().toEqualTypeOf<ContractReplyTokenLimit>();
  });
});
