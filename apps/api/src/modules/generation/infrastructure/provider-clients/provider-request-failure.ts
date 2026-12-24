import { fetchFailureCodeOf } from '../../../../platform/outbound-http/fetch-failure-code.js';
import { RedirectRefusedError } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import { GenerationProviderUnavailableError } from '../../../providers/index.js';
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

export function transportTimeoutMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }

  if (error.name === 'TimeoutError') {
    return OVERALL_TIMEOUT_MESSAGE;
  }

  const code = fetchFailureCodeOf(error);

  return code === null ? undefined : TIMEOUT_MESSAGES_BY_CAUSE.get(code);
}

function ownExplanation(error: unknown): string | undefined {
  return error instanceof RedirectRefusedError || error instanceof GenerationProviderUnavailableError
    ? error.message
    : transportTimeoutMessage(error);
}

function describeNetworkFailure(error: unknown, providerUrl: URL | null): string {
  const code = fetchFailureCodeOf(error);
  const reason = code === null ? '' : ` (${code})`;
  const address = providerUrl === null ? '' : `: ${providerUrl.origin}`;

  return `Провайдер недоступен${reason}${address}.`;
}

export function providerRequestFailure(error: unknown, providerBaseUrl: string): ProviderGenerationError {
  const explanation = ownExplanation(error);

  if (explanation !== undefined) {
    return new ProviderGenerationError(explanation, { cause: error });
  }

  const providerUrl = URL.parse(providerBaseUrl);

  if (providerUrl !== null && (providerUrl.username !== '' || providerUrl.password !== '')) {
    return new ProviderGenerationError(
      `В адресе провайдера указаны логин или пароль, такой адрес не поддерживается: ${providerUrl.origin}.`,
    );
  }

  return new ProviderGenerationError(describeNetworkFailure(error, providerUrl), { cause: error });
}
