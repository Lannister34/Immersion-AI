import type { ReplyTokenLimit as ContractReplyTokenLimit } from '@immersion/contracts/fields';
import type {
  ChatReplyPromptPreviewRendererDiagnostics,
  ChatReplyPromptPreviewSource,
  ContextBudgetStatus as ContractContextBudgetStatus,
} from '@immersion/contracts/generation';
import type { ContextTrimStrategy, ResponseLanguage } from '@immersion/contracts/settings';
import type { TEMPLATE_VARIABLE_KEYS, TemplateVariableAlias } from '@immersion/contracts/templates';
import type {
  ContextBudgetStatus as DomainContextBudgetStatus,
  ReplyTokenLimit as DomainReplyTokenLimit,
  PromptContextTrimStrategy,
  PromptResponseLanguage,
  PromptTemplateDiagnostics,
  PromptTemplateSourceKind,
  promptVariableAliases,
} from '@immersion/domain/prompting';
import { describe, expectTypeOf, it } from 'vitest';

describe('prompt types shared by the domain and the preview contract', () => {
  it('renderer diagnostics match the preview contract field for field', () => {
    expectTypeOf<PromptTemplateDiagnostics>().toEqualTypeOf<ChatReplyPromptPreviewRendererDiagnostics>();
  });

  it('prompt source kinds match the preview contract', () => {
    expectTypeOf<PromptTemplateSourceKind>().toEqualTypeOf<ChatReplyPromptPreviewSource['kind']>();
  });

  it('the trim strategies match the sampler preset contract', () => {
    expectTypeOf<PromptContextTrimStrategy>().toEqualTypeOf<ContextTrimStrategy>();
  });

  it('the budget statuses match the preview contract', () => {
    expectTypeOf<DomainContextBudgetStatus>().toEqualTypeOf<ContractContextBudgetStatus>();
  });

  it('the response languages match the profile contract', () => {
    expectTypeOf<PromptResponseLanguage>().toEqualTypeOf<ResponseLanguage>();
  });

  it('the reply token limit matches the contract: a token count or unlimited', () => {
    expectTypeOf<DomainReplyTokenLimit>().toEqualTypeOf<ContractReplyTokenLimit>();
  });

  it('the template variable names and their keys match the published vocabulary', () => {
    expectTypeOf<keyof typeof promptVariableAliases>().toEqualTypeOf<TemplateVariableAlias>();
    expectTypeOf<typeof promptVariableAliases>().toEqualTypeOf<typeof TEMPLATE_VARIABLE_KEYS>();
  });
});
