import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { stubFetch } from '../../test-support/stub-fetch';

const reloadIntoLogin = vi.hoisted(() => vi.fn());

vi.mock('./reload-into-login', () => ({ reloadIntoLogin }));

async function importClientBuiltWith(apiBaseUrl: string | undefined) {
  vi.stubEnv('VITE_API_BASE_URL', apiBaseUrl);

  return import('./app-api-client');
}

describe('apiClient', () => {
  beforeEach(() => {
    vi.resetModules();
    reloadIntoLogin.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends requests to the configured API origin', async () => {
    const { apiClient } = await importClientBuiltWith('http://127.0.0.1:4799');
    const fetch = stubFetch().mockResolvedValue(Response.json({}));

    await apiClient.get('/api/chats', z.unknown());

    expect(fetch.mock.calls[0]?.[0]).toBe('http://127.0.0.1:4799/api/chats');
    expect(apiClient.url('/api/chats/%D1%87%D0%B0%D1%82/export')).toBe(
      'http://127.0.0.1:4799/api/chats/%D1%87%D0%B0%D1%82/export',
    );
  });

  it('leaves a request path relative to the page when no API origin is configured', async () => {
    const { apiClient } = await importClientBuiltWith(undefined);

    expect(apiClient.url('/api/chats')).toBe('/api/chats');
  });

  it('reloads the page into the login screen when the web session has ended', async () => {
    const { apiClient } = await importClientBuiltWith(undefined);
    stubFetch().mockResolvedValue(
      Response.json(
        { code: 'web_login_required', message: 'Сеанс закончился: обновите страницу и введите пароль.' },
        { status: 401 },
      ),
    );

    await expect(apiClient.deleteWithoutContent('/api/chats/x')).rejects.toMatchObject({ statusCode: 401 });
    expect(reloadIntoLogin).toHaveBeenCalledTimes(1);
  });
});
