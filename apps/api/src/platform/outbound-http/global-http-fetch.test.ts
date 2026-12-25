import { describe, expect, it } from 'vitest';

import { stubGlobalFetch } from '../../test-support/global-fetch-stub.js';
import { globalHttpFetch } from './global-http-fetch.js';

describe('globalHttpFetch', () => {
  it('sends the request through the fetch installed when it is called, not the one present at import', async () => {
    const url = 'http://127.0.0.1:59998/v1/chat/completions';
    const http = stubGlobalFetch();
    http.on('POST', url, () => Response.json({ choices: [{ message: { content: 'Привет' } }] }));

    const response = await globalHttpFetch(url, { body: JSON.stringify({ model: 'модель' }), method: 'POST' });

    expect(http.requests.map((request) => ({ body: JSON.parse(request.bodyText), url: request.url }))).toEqual([
      { body: { model: 'модель' }, url },
    ]);
    expect(await response.json()).toEqual({ choices: [{ message: { content: 'Привет' } }] });
  });

  it.each([
    'http://writer:hunter2@127.0.0.1:59998/v1/models',
    'http://writer@127.0.0.1:59998/v1/models',
    'http://:hunter2@127.0.0.1:59998/v1/models',
  ])('cannot build a request for %s: fetch refuses a url with a login before it connects, and quotes it', async (url) => {
    const refusal = await globalHttpFetch(url, {}).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(TypeError);
    expect(refusal).toMatchObject({ message: expect.stringMatching(/includes credentials/u) });
    expect(String(refusal)).toContain(url);
  });

  it('builds a request for a url whose login and password are both empty', () => {
    expect(new Request('http://:@127.0.0.1:59998/v1/models').url).toBe('http://127.0.0.1:59998/v1/models');
  });
});
