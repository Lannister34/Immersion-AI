import { beforeEach, describe, expect, it } from 'vitest';

import { createHttpStub, type HttpStub } from '../../../test-support/http-stub.js';
import type { LlamaHealthProbe } from '../application/llama-server-ports.js';
import { createLlamaHealthProbe } from './llama-health-probe.js';

const PORT = 59_999;
const HEALTH_URL = `http://127.0.0.1:${PORT}/health`;

describe('llama-server health probe', () => {
  let http: HttpStub;
  let probe: LlamaHealthProbe;

  beforeEach(() => {
    http = createHttpStub();
    probe = createLlamaHealthProbe({ httpFetch: http.fetch });
  });

  it('treats a /health body with status ok as ready', async () => {
    http.on('GET', HEALTH_URL, () => Response.json({ status: 'ok' }));

    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(true);
    expect(http.requestLines()).toEqual([`GET ${HEALTH_URL}`]);
  });

  it('treats a /health body without status ok as not ready', async () => {
    http.once('GET', HEALTH_URL, () => Response.json({ status: 'loading model' }));
    http.once('GET', HEALTH_URL, () => Response.json({ state: 'ok' }));
    http.once('GET', HEALTH_URL, () => Response.json(null));

    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
  });

  it('treats a failing status as not ready, whatever the body says', async () => {
    http.on('GET', HEALTH_URL, () => Response.json({ status: 'ok' }, { status: 503 }));

    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
  });

  it('treats a non-JSON body as not ready', async () => {
    http.on('GET', HEALTH_URL, () => new Response('ok', { status: 200 }));

    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
  });

  it('treats a refused connection as not ready', async () => {
    await expect(probe.isHealthy(PORT, 2000)).resolves.toBe(false);
  });
});
