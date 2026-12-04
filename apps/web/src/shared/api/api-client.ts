import type { ZodType, z } from 'zod';

import { ApiError, type ApiMethod } from './api-error';
import { decodeResponseBody, encodeRequestBody, readProblem } from './api-payload';

export interface ApiRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ApiClientOptions {
  apiOrigin: string | null;
  defaultTimeoutMs: number;
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  onSessionEnded: () => void;
}

export interface ApiClient {
  delete<T>(path: string, response: ZodType<T>, options?: ApiRequestOptions): Promise<T>;
  deleteWithoutContent(path: string, options?: ApiRequestOptions): Promise<void>;
  get<T>(path: string, response: ZodType<T>, options?: ApiRequestOptions): Promise<T>;
  patch<S extends ZodType, T>(
    path: string,
    body: z.input<S>,
    request: S,
    response: ZodType<T>,
    options?: ApiRequestOptions,
  ): Promise<T>;
  post<S extends ZodType, T>(
    path: string,
    body: z.input<S>,
    request: S,
    response: ZodType<T>,
    options?: ApiRequestOptions,
  ): Promise<T>;
  put<S extends ZodType, T>(
    path: string,
    body: z.input<S>,
    request: S,
    response: ZodType<T>,
    options?: ApiRequestOptions,
  ): Promise<T>;
  url(path: string): string;
}

interface Reply {
  ok: boolean;
  status: number;
  text: string;
}

const SESSION_ENDED_CODE = 'web_login_required';

export function createApiClient(clientOptions: ApiClientOptions): ApiClient {
  const url = (path: string): string =>
    clientOptions.apiOrigin === null ? path : new URL(path, clientOptions.apiOrigin).toString();

  function failureOf(method: ApiMethod, path: string, reply: Reply): ApiError {
    const label = `${method} ${path}`;
    const problem = readProblem(reply.text);

    if (problem === null) {
      return new ApiError(`${label} answered HTTP ${reply.status}.`, {
        kind: 'http',
        method,
        statusCode: reply.status,
      });
    }

    if (reply.status === 401 && problem.code === SESSION_ENDED_CODE) {
      clientOptions.onSessionEnded();
    }

    return new ApiError(`${label} answered ${reply.status} ${problem.code}: ${problem.message}`, {
      kind: 'problem',
      method,
      problem,
      statusCode: reply.status,
    });
  }

  async function send(
    method: ApiMethod,
    path: string,
    body: string | null,
    options: ApiRequestOptions,
  ): Promise<Reply> {
    const label = `${method} ${path}`;
    const callerSignal = options.signal;

    if (callerSignal?.aborted) {
      throw new ApiError(`${label} was aborted before it was sent.`, {
        cause: callerSignal.reason,
        kind: 'aborted',
        method,
      });
    }

    const timeoutMs = options.timeoutMs ?? clientOptions.defaultTimeoutMs;
    const controller = new AbortController();
    const abortWithCaller = (): void => controller.abort(callerSignal?.reason);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException(`${label} timed out after ${timeoutMs} ms.`, 'TimeoutError'));
    }, timeoutMs);
    callerSignal?.addEventListener('abort', abortWithCaller, { once: true });

    const headers: Record<string, string> = { Accept: 'application/json' };
    const init: RequestInit = { headers, method, signal: controller.signal };

    if (body !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = body;
    }

    try {
      const response = await clientOptions.fetch(url(path), init);
      const text = await response.text();

      return { ok: response.ok, status: response.status, text };
    } catch (error) {
      if (callerSignal?.aborted) {
        throw new ApiError(`${label} was aborted.`, { cause: error, kind: 'aborted', method });
      }
      if (timedOut) {
        throw new ApiError(`${label} timed out after ${timeoutMs} ms.`, { cause: error, kind: 'timeout', method });
      }
      throw new ApiError(`${label} could not reach the server.`, { cause: error, kind: 'network', method });
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', abortWithCaller);
    }
  }

  async function exchange<T>(
    method: ApiMethod,
    path: string,
    body: string | null,
    response: ZodType<T>,
    options: ApiRequestOptions = {},
  ): Promise<T> {
    const reply = await send(method, path, body, options);

    if (!reply.ok) {
      throw failureOf(method, path, reply);
    }

    return decodeResponseBody(`${method} ${path}`, reply.status, reply.text, response);
  }

  async function exchangeWithBody<S extends ZodType, T>(
    method: ApiMethod,
    path: string,
    body: z.input<S>,
    request: S,
    response: ZodType<T>,
    options?: ApiRequestOptions,
  ): Promise<T> {
    return exchange(method, path, encodeRequestBody(`${method} ${path}`, request, body), response, options);
  }

  return {
    delete: (path, response, options) => exchange('DELETE', path, null, response, options),
    deleteWithoutContent: async (path, options = {}) => {
      const reply = await send('DELETE', path, null, options);

      if (!reply.ok) {
        throw failureOf('DELETE', path, reply);
      }
    },
    get: (path, response, options) => exchange('GET', path, null, response, options),
    patch: (path, body, request, response, options) =>
      exchangeWithBody('PATCH', path, body, request, response, options),
    post: (path, body, request, response, options) => exchangeWithBody('POST', path, body, request, response, options),
    put: (path, body, request, response, options) => exchangeWithBody('PUT', path, body, request, response, options),
    url,
  };
}
