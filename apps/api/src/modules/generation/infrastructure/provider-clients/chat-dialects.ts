import type { ProviderApiKind } from '@immersion/contracts/providers';

import { createAnthropicDialect } from './anthropic/dialect.js';
import type { ChatDialect } from './chat-dialect.js';
import { openAiCloudDialect, openAiCompatibleDialect } from './openai/dialects.js';
import type { ProviderClientDependencies } from './provider-client-dependencies.js';

export type ChatDialects = Readonly<Record<ProviderApiKind, ChatDialect>>;

export function createChatDialects(dependencies: ProviderClientDependencies): ChatDialects {
  return {
    anthropic: createAnthropicDialect(dependencies),
    'openai-cloud': openAiCloudDialect,
    'openai-compatible': openAiCompatibleDialect,
  };
}
