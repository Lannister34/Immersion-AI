import { MockAgent } from 'undici';
import { describe, expect, it } from 'vitest';

import { useGlobalDispatcher } from '../../test-support/use-global-dispatcher.js';
import { dispatcherWithoutTimeouts } from './dispatcher-without-timeouts.js';
import { globalHttpFetch } from './global-http-fetch.js';

describe('dispatcherWithoutTimeouts', () => {
  it('sends through the dispatcher installed when it is called, so a proxy Node reads from its environment stays in use', async () => {
    const installed = new MockAgent();
    installed.disableNetConnect();
    installed.get('http://provider.test').intercept({ path: '/v1/models' }).reply(200, 'Ответ через прокси');
    useGlobalDispatcher(installed);

    const response = await globalHttpFetch('http://provider.test/v1/models', {
      dispatcher: dispatcherWithoutTimeouts(),
    });

    expect(await response.text()).toBe('Ответ через прокси');
  });
});
