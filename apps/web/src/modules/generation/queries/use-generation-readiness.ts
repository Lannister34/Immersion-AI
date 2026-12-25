import { useQuery } from '@tanstack/react-query';

import { type GenerationReadinessViewModel, toGenerationReadiness } from '../view-models/generation-readiness';
import { generationReadinessQueryOptions } from './generation-readiness-query';

export function useGenerationReadiness(): GenerationReadinessViewModel {
  const { data, isError, isLoading } = useQuery(generationReadinessQueryOptions());

  return toGenerationReadiness({ isError, isLoading, readiness: data });
}
