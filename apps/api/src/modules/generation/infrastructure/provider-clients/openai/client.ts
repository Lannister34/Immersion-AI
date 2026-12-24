import { fetchRefusingRedirects } from '../../../../../platform/outbound-http/fetch-refusing-redirects.js';
import type { HttpFetch } from '../../../../../platform/outbound-http/http-fetch.js';
import { resolveProviderApiUrl } from '../../../../providers/index.js';
import type {
  ChatCompletionClient,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from '../../../application/chat-completion-client.js';
import { ProviderGenerationError } from '../../../application/generation-errors.js';
import { buildRequestSignal, isAbortError, readProviderErrorText } from '../http.js';
import type { ProviderClientDependencies } from '../provider-client-dependencies.js';
import { providerRequestFailure } from '../provider-request-failure.js';
import { readProviderReply } from '../reply-reader.js';
import { readOpenAiJsonReply, readOpenAiStreamEvent } from './reply.js';
import { buildOpenAiBody, buildOpenAiHeaders } from './request.js';

export class OpenAiClient implements ChatCompletionClient {
  private readonly httpFetch: HttpFetch;

  constructor(dependencies: Pick<ProviderClientDependencies, 'httpFetch'>) {
    this.httpFetch = dependencies.httpFetch;
  }

  async completeChat(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const url = resolveProviderApiUrl(request.endpoint.baseUrl, 'chat/completions');
    let response: Response;

    try {
      response = await fetchRefusingRedirects(this.httpFetch, url, {
        method: 'POST',
        headers: buildOpenAiHeaders(request.endpoint.apiKey),
        body: JSON.stringify(buildOpenAiBody(request)),
        signal: buildRequestSignal(request.signal),
      });
    } catch (error) {
      if (request.signal?.aborted || isAbortError(error)) {
        throw error;
      }

      throw providerRequestFailure(error);
    }

    if (!response.ok) {
      throw new ProviderGenerationError(
        `Provider returned HTTP ${response.status}${await readProviderErrorText(response)}`,
      );
    }

    return readProviderReply(response, request, {
      readJson: readOpenAiJsonReply,
      readStreamEvent: readOpenAiStreamEvent,
    });
  }
}
