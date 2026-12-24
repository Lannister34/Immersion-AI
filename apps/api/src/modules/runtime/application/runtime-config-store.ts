import type { RuntimeConfigCommand, RuntimeConfigSnapshot } from '@immersion/contracts/runtime';

export interface RuntimeConfigStore {
  read(): RuntimeConfigSnapshot;
  merge(patch: RuntimeConfigCommand): Promise<void>;
}
