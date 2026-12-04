import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { createCapturingLogger } from '../test-support/capturing-logger.js';
import { bootApiServer } from './boot-api-server.js';
import type { ListenableApi } from './start-api-server.js';

describe('bootApiServer', () => {
  const apps: Pick<ListenableApi, 'close'>[] = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  function track<App extends Pick<ListenableApi, 'close'>>(app: App): App {
    apps.push(app);

    return app;
  }

  function recordingSteps(app: { readonly server: { readonly listening: boolean } }) {
    const steps: string[] = [];

    return {
      steps,
      sequence: {
        address: { host: '127.0.0.1', port: 0 },
        runStartupMaintenance: async () => {
          steps.push(`maintenance (listening: ${app.server.listening})`);
        },
        reconnectRuntime: async () => {
          steps.push(`reconnect (listening: ${app.server.listening})`);
        },
      },
    };
  }

  it('runs startup maintenance before listening, and reconnects the runtime only after a successful listen', async () => {
    const app = track(Fastify());
    const { steps, sequence } = recordingSteps(app);

    await bootApiServer(app, sequence);

    expect(steps).toEqual(['maintenance (listening: false)', 'reconnect (listening: true)']);
  });

  it('closes the app and rejects without reconnecting when listen fails', async () => {
    const holder = track(Fastify());
    const takenPort = Number(new URL(await holder.listen({ host: '127.0.0.1', port: 0 })).port);
    const { logger } = createCapturingLogger();
    const app = track(Fastify({ loggerInstance: logger }));
    let closed = false;
    app.addHook('onClose', async () => {
      closed = true;
    });
    const { steps, sequence } = recordingSteps(app);

    await expect(
      bootApiServer(app, { ...sequence, address: { host: '127.0.0.1', port: takenPort } }),
    ).rejects.toMatchObject({ code: 'EADDRINUSE' });
    expect(closed).toBe(true);
    expect(steps).toEqual(['maintenance (listening: false)']);
  });

  it('keeps serving and logs when the runtime reconnect fails', async () => {
    const { logger, lines } = createCapturingLogger();
    const app = track(Fastify({ loggerInstance: logger }));
    app.get('/health', async () => ({ ok: true }));
    const { sequence } = recordingSteps(app);

    await expect(
      bootApiServer(app, {
        ...sequence,
        reconnectRuntime: async () => {
          throw new Error('llama-server unreachable');
        },
      }),
    ).resolves.toBeUndefined();

    expect(app.server.listening).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    expect(lines).toContainEqual(
      expect.objectContaining({ level: 'error', msg: 'API is serving, but reconnecting the runtime failed' }),
    );
  });
});
