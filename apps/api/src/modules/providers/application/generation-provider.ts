import type { GenerationProviderEndpoint } from '../domain/provider-usability.js';
import { type ActiveProviderStatusDependencies, getActiveProviderStatus } from './get-active-provider-status.js';
import { describeProviderIssue } from './provider-issue-messages.js';

export class GenerationProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerationProviderUnavailableError';
  }
}

export async function resolveGenerationProviderEndpoint(
  dependencies: ActiveProviderStatusDependencies,
): Promise<GenerationProviderEndpoint> {
  const { usability } = await getActiveProviderStatus(dependencies);

  if (!usability.ok) {
    throw new GenerationProviderUnavailableError(describeProviderIssue(usability.issue));
  }

  return usability.endpoint;
}
