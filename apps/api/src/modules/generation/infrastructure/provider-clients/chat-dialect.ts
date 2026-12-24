import type { ChatCompletionEndpoint, ChatCompletionRequest } from '../../application/chat-completion-client.js';
import type { ProviderReplyReaders } from './reply-reader.js';

export type ProviderRequestBody = Readonly<Record<string, unknown>>;

export interface ChatDialect extends ProviderReplyReaders {
  buildBody(request: ChatCompletionRequest): Promise<ProviderRequestBody>;
  buildHeaders(apiKey: string | null): Record<string, string>;
  resolveUrl(endpoint: ChatCompletionEndpoint): string;
}
