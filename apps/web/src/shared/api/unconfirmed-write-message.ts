import { ApiError, type ApiMethod } from './api-error';

const WRITE_METHODS: ReadonlySet<ApiMethod> = new Set<ApiMethod>(['DELETE', 'PATCH', 'POST', 'PUT']);

export function unconfirmedWriteMessage(error: unknown): string | null {
  if (
    error instanceof ApiError &&
    error.kind === 'timeout' &&
    error.method !== null &&
    WRITE_METHODS.has(error.method)
  ) {
    return 'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.';
  }
  return null;
}
