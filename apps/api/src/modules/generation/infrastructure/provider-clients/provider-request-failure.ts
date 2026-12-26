import { fetchFailureCodeOf } from '../../../../platform/outbound-http/fetch-failure-code.js';
import { RedirectRefusedError } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import { hasUrlLogin } from '../../../providers/index.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';

const OVERALL_TIMEOUT_MESSAGE = 'Ответ модели не уложился в отведённое время, запрос прерван.';

function ownExplanation(error: unknown): string | undefined {
  if (error instanceof RedirectRefusedError) {
    return error.message;
  }

  return error instanceof Error && error.name === 'TimeoutError' ? OVERALL_TIMEOUT_MESSAGE : undefined;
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

  if (providerUrl !== null && hasUrlLogin(providerUrl)) {
    return new ProviderGenerationError(
      `В адресе провайдера указаны логин или пароль, такой адрес не поддерживается: ${providerUrl.origin}.`,
    );
  }

  return new ProviderGenerationError(describeNetworkFailure(error, providerUrl), { cause: error });
}
