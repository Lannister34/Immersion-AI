import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach } from 'vitest';

import { domFetchGuard } from './dom-fetch-guard';
import { manualQueryIntervals } from './manual-query-intervals';
import { mediaQueryStub } from './media-query-stub';
import { SETTLE_TIMEOUT_MS } from './settle-timeout';

configure({ asyncUtilTimeout: SETTLE_TIMEOUT_MS });
manualQueryIntervals.install();
window.scrollTo = () => undefined;
mediaQueryStub.install(window);

afterEach(() => {
  cleanup();
  mediaQueryStub.matchOnly([]);
  domFetchGuard.assertNoneRefused();
});
afterAll(() => {
  domFetchGuard.assertNoneRefused();
});
