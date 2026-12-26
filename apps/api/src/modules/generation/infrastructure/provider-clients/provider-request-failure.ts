import { fetchFailureCodeOf } from '../../../../platform/outbound-http/fetch-failure-code.js';
import { RedirectRefusedError } from '../../../../platform/outbound-http/fetch-refusing-redirects.js';
import { hasUrlLogin } from '../../../providers/index.js';
import { ProviderGenerationError } from '../../application/generation-errors.js';

const TIMEOUT_MESSAGE = 'Провайдер не ответил за отведённое время, запрос прерван.';

function describeNetworkFailure(reason: string | null, providerUrl: URL | null): string {
  const shownReason = reason === null ? '' : ` (${reason})`;
  const address = providerUrl === null ? '' : `: ${providerUrl.origin}`;

  return `Провайдер недоступен${shownReason}${address}.`;
}

export function providerRequestFailure(error: unknown, providerBaseUrl: string): ProviderGenerationError {
  if (error instanceof RedirectRefusedError) {
    return new ProviderGenerationError(`Провайдер ответил перенаправлением (HTTP ${error.status}).`, {
      explanation: error.message,
    });
  }

  if (error instanceof Error && error.name === 'TimeoutError') {
    return new ProviderGenerationError(TIMEOUT_MESSAGE, { cause: error });
  }

  const providerUrl = URL.parse(providerBaseUrl);

  if (providerUrl !== null && hasUrlLogin(providerUrl)) {
    return new ProviderGenerationError(
      `В адресе провайдера указаны логин или пароль, такой адрес не поддерживается: ${providerUrl.origin}.`,
    );
  }

  const code = fetchFailureCodeOf(error);

  return code === null
    ? new ProviderGenerationError(describeNetworkFailure(error instanceof Error ? error.name : null, providerUrl), {
        explanation: describeNetworkFailure(null, providerUrl),
      })
    : new ProviderGenerationError(describeNetworkFailure(code, providerUrl), { cause: error });
}
