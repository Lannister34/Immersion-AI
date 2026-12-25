import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { manualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useGenerationReadiness } from './use-generation-readiness';

const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'supported',
};

describe('useGenerationReadiness', () => {
  it('sends one request per poll however many consumers it has', async () => {
    let readiness = READY;
    const fetchStub = stubFetch().mockImplementation(() => Promise.resolve(Response.json(readiness)));
    const { result } = await renderHookWithProviders(() => [useGenerationReadiness(), useGenerationReadiness()]);
    await waitFor(() =>
      expect(result.current.map(({ vision }) => vision.label)).toEqual(Array(2).fill('Изображения: да')),
    );
    expect(fetchStub).toHaveBeenCalledTimes(1);

    readiness = { ...READY, visionSupport: 'unsupported' };
    expect(manualQueryIntervals.fire()).toBe(2);

    await waitFor(() =>
      expect(result.current.map(({ vision }) => vision.label)).toEqual(Array(2).fill('Изображения: нет')),
    );
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });
});
