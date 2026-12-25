import { fetchRefusingRedirects } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import type { HttpFetch } from '../../../../platform/outbound-http/http-fetch.js';
import type {
  ChatCompletionClient,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from '../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';
import type { ChatDialect } from './chat-dialect.js';
import { type ChatDialects, createChatDialects } from './chat-dialects.js';
import { buildRequestSignal, isAbortError, readProviderErrorText } from './http.js';
import type { ProviderClientDependencies } from './provider-client-dependencies.js';
import { providerRequestFailure } from './provider-request-failure.js';
import { readProviderReply } from './reply-reader.js';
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
    const response = await this.send(request, dialect);

    if (!response.ok) {
      throw new ProviderGenerationError(
        `Provider returned HTTP ${response.status}${await readProviderErrorText(response)}`,
      );
    }

    return readProviderReply(response, request, dialect);
  }

  private async send(request: ChatCompletionRequest, dialect: ChatDialect): Promise<Response> {
    const { endpoint, signal } = request;
    const body = await dialect.buildBody(request);

    try {
      return await fetchRefusingRedirects(this.httpFetch, dialect.resolveUrl(endpoint), {
        method: 'POST',
        headers: buildProviderRequestHeaders(endpoint.apiKind, endpoint.apiKey),
        body: JSON.stringify(body),
        signal: buildRequestSignal(signal),
      });
    } catch (error) {
      signal?.throwIfAborted();

      if (isAbortError(error)) {
        throw error;
      }

      throw providerRequestFailure(error, endpoint.baseUrl);
    }
  }
}
