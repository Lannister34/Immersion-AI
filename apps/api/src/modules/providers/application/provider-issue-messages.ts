import type {
  ExternalProviderIssue,
  ProviderTargetIssue,
  ProviderUsabilityIssue,
} from '../domain/provider-usability.js';

const providerIssueMessages: Record<ProviderUsabilityIssue, string> = {
  api_key_missing: 'API-ключ провайдера не задан. Укажите его на странице API.',
  builtin_not_running: 'Встроенный сервер не запущен.',
  model_missing: 'Модель провайдера не выбрана. Выберите её на странице API.',
  url_invalid: 'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
  url_login_unsupported:
    'Логин и пароль в URL внешнего API не поддерживаются. Уберите их, а ключ укажите в поле «API-ключ» на странице API.',
  url_missing: 'URL внешнего API не настроен.',
};

const readinessIssueMessages: Record<ExternalProviderIssue, string> = {
  ...providerIssueMessages,
  url_missing: `${providerIssueMessages.url_missing} Укажите endpoint на странице API.`,
};

const connectionIssueMessages: Record<ProviderTargetIssue, string> = {
  ...providerIssueMessages,
  api_key_missing: 'API-ключ провайдера не задан — список моделей запросить не у кого.',
};

export function describeProviderIssue(issue: ProviderUsabilityIssue): string {
  return providerIssueMessages[issue];
}

export function describeProviderReadinessIssue(issue: ExternalProviderIssue): string {
  return readinessIssueMessages[issue];
}

export function describeProviderConnectionIssue(issue: ProviderTargetIssue): string {
  return connectionIssueMessages[issue];
}
