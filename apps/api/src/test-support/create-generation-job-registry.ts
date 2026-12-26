import { apiProblems } from '../composition/api-problems.js';
import { InMemoryGenerationJobRegistry } from '../modules/generation/index.js';
import { createCapturingLogger } from './capturing-logger.js';
import { createManualClock } from './manual-clock.js';

type RegistryOptions = ConstructorParameters<typeof InMemoryGenerationJobRegistry>[0];

export function createGenerationJobRegistry(options: Partial<RegistryOptions> = {}): InMemoryGenerationJobRegistry {
  return new InMemoryGenerationJobRegistry({
    clock: createManualClock(),
    describeFailure: (error) => apiProblems.map(error),
    logger: createCapturingLogger().logger,
    ...options,
  });
}
