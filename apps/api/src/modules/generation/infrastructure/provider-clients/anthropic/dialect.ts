import { resolveProviderApiUrl } from '../../../../providers/index.js';
import type { ChatDialect } from '../chat-dialect.js';
import type { ProviderClientDependencies } from '../provider-client-dependencies.js';
import { AnthropicModelOutputLimits } from './model-output-limit.js';
import { readAnthropicJsonReply, readAnthropicStreamEvent } from './reply.js';
import { buildAnthropicBody, buildAnthropicHeaders } from './request.js';

export function createAnthropicDialect(dependencies: ProviderClientDependencies): ChatDialect {
  const outputLimits = new AnthropicModelOutputLimits(dependencies);

  return {
    async buildBody(request) {
      const maxTokens = request.maxTokens ?? (await outputLimits.resolve(request.endpoint, request.signal));

      return buildAnthropicBody(request, maxTokens);
    },
    buildHeaders: buildAnthropicHeaders,
    readJson: readAnthropicJsonReply,
    readStreamEvent: readAnthropicStreamEvent,
    resolveUrl: ({ baseUrl }) => resolveProviderApiUrl(baseUrl, 'messages'),
  };
}
