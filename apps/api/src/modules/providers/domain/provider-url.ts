export type ProviderApiPath = 'chat/completions' | 'messages' | 'models';

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/u, '');
}

function joinApiVersion(normalizedBaseUrl: string, path: string): string {
  return normalizedBaseUrl.endsWith('/v1') ? `${normalizedBaseUrl}/${path}` : `${normalizedBaseUrl}/v1/${path}`;
}

export function normalizeProviderBaseUrl(value: string): string | null {
  const url = URL.parse(trimTrailingSlashes(value.trim()));

  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    return null;
  }

  return trimTrailingSlashes(url.toString());
}

export function hasUrlLogin(url: URL): boolean {
  return url.username !== '' || url.password !== '';
}

export function resolveProviderApiUrl(normalizedBaseUrl: string, path: ProviderApiPath): string {
  return joinApiVersion(normalizedBaseUrl, path);
}

export function resolveProviderModelUrl(normalizedBaseUrl: string, model: string): string {
  return joinApiVersion(normalizedBaseUrl, `models/${encodeURIComponent(model)}`);
}

export function resolveProviderServerRoot(normalizedBaseUrl: string): string {
  return normalizedBaseUrl.replace(/\/v1$/u, '');
}
