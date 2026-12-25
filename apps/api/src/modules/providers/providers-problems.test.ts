import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { installProblemHandler } from '../../platform/http/problem-handler.js';
import { createProblemTable } from '../../platform/http/problem-table.js';
import { createCapturingLogger } from '../../test-support/capturing-logger.js';
import { createHttpStub } from '../../test-support/http-stub.js';
import { createInMemoryUserSettings } from '../../test-support/in-memory-user-settings.js';
import { createProvidersModule, providersProblems } from './index.js';

describe('providers problems', () => {
  it('reports a stored provider URL of an unsupported protocol as 409 generation_provider_unavailable', async () => {
    const http = createHttpStub();
    const logs = createCapturingLogger();
    const providers = createProvidersModule({
      httpFetch: http.fetch,
      logger: logs.logger,
      runtimeEndpoint: { getRunningEndpoint: () => Promise.resolve(null) },
      settingsDocument: createInMemoryUserSettings({
        activeProvider: 'custom',
        backendMode: 'external',
        providerConfigs: { custom: { url: 'ftp://127.0.0.1:5001' } },
      }),
    });
    const app = Fastify({ loggerInstance: logs.logger });
    installProblemHandler(app, { table: createProblemTable(providersProblems) });
    app.get('/endpoint', () => providers.resolveGenerationProviderEndpoint());

    const response = await app.inject({ method: 'GET', url: '/endpoint' });
    await app.close();

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: 'generation_provider_unavailable',
      message: 'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
    });
    expect(http.requests).toEqual([]);
    expect(logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });
});
