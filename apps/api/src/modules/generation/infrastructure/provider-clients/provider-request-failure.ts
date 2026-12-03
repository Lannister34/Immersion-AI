import { ProviderGenerationError } from '../../application/generation-errors.js';

const TIMEOUT_MESSAGES_BY_CAUSE: ReadonlyMap<string, string> = new Map([
  [
    'UND_ERR_HEADERS_TIMEOUT',
    'Модель слишком долго не начинала отвечать, запрос прерван. Возможно, не хватает видеопамяти.',
  ],
  [
    'UND_ERR_BODY_TIMEOUT',
    'Модель надолго замолчала посреди ответа, запрос прерван. Возможно, не хватает видеопамяти.',
  ],
]);

const OVERALL_TIMEOUT_MESSAGE = 'Ответ модели не уложился в отведённое время, запрос прерван.';

function codeOfCause(error: Error): string | undefined {
  const { cause } = error;

  if (typeof cause === 'object' && cause !== null && 'code' in cause && typeof cause.code === 'string') {
    return cause.code;
  }

  return undefined;
}

export function transportTimeoutMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }

  if (error.name === 'TimeoutError') {
    return OVERALL_TIMEOUT_MESSAGE;
  }

  const code = codeOfCause(error);

  return code === undefined ? undefined : TIMEOUT_MESSAGES_BY_CAUSE.get(code);
}

export function providerRequestFailure(error: unknown): ProviderGenerationError {
  const timeoutMessage = transportTimeoutMessage(error);

  if (timeoutMessage !== undefined) {
    return new ProviderGenerationError(timeoutMessage);
  }

  return new ProviderGenerationError(error instanceof Error ? error.message : 'Provider request failed.');
}
