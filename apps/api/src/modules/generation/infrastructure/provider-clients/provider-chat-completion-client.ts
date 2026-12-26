import { isAbortError } from '../../../../platform/abort-error.js';
import { dispatcherWithoutTimeouts } from '../../../../platform/outbound-http/dispatcher-without-timeouts.js';
import { fetchRefusingRedirects } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import type {
  ChatCompletionClient,
  ChatCompletionEndpoint,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from '../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';
import type { ChatDialect, ProviderRequestBody } from './chat-dialect.js';
import { type ChatDialects, createChatDialects } from './chat-dialects.js';
import { readProviderErrorText } from './http.js';
import type { ProviderClientDependencies } from './provider-client-dependencies.js';
import { providerRequestFailure } from './provider-request-failure.js';
import { readProviderReply } from './reply-reader.js';
import { type ReplyTimeLimits, startReplyTimeLimits } from './reply-time-limits.js';
import { buildProviderRequestHeaders } from './request-headers.js';

export class ProviderChatCompletionClient implements ChatCompletionClient {
  private readonly dialects: ChatDialects;
  private readonly httpFetch: HttpFetch;

  constructor(dependencies: ProviderClientDependencies) {
    this.dialects = createChatDialects(dependencies);
    this.httpFetch = dependencies.httpFetch;
  }

  async completeChat(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const dialect = this.dialects[request.endpoint.apiKind];
    const body = await dialect.buildBody(request);
    const limits = startReplyTimeLimits(request.onDelta ? 'stream' : 'whole', request.signal);

    try {
      const response = await this.send(request.endpoint, dialect, body, limits);

      if (!response.ok) {
        const refusal = `Provider returned HTTP ${response.status}`;

        throw new ProviderGenerationError(refusal, {
          explanation: `${refusal}${await readProviderErrorText(response)}`,
        });
      }

      return await readProviderReply(response, request, dialect, limits);
    } finally {
      limits.stop();
    }
  }

  private async send(
    endpoint: ChatCompletionEndpoint,
    dialect: ChatDialect,
    body: ProviderRequestBody,
    { signal }: Pick<ReplyTimeLimits, 'signal'>,
  ): Promise<Response> {
    try {
      return await fetchRefusingRedirects(this.httpFetch, dialect.resolveUrl(endpoint), {
        method: 'POST',
        headers: buildProviderRequestHeaders(endpoint.apiKind, endpoint.apiKey),
        body: JSON.stringify(body),
        signal,
        dispatcher: dispatcherWithoutTimeouts(),
      });
    } catch (error) {
      signal.throwIfAborted();

      if (isAbortError(error)) {
        throw error;
      }

      throw providerRequestFailure(error, endpoint.baseUrl);
    }
  }
}
