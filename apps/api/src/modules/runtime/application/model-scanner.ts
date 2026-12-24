import type { RuntimeModelSummary, RuntimeModelsDirStatus } from '@immersion/contracts/runtime';

export interface ScannedModelSummary extends Omit<RuntimeModelSummary, 'isActive'> {
  readonly reachablePaths: readonly string[];
}

export interface RuntimeModelScanResult {
  directories: RuntimeModelsDirStatus[];
  models: ScannedModelSummary[];
}

export interface ModelScanner {
  scan(modelsDirs: readonly string[]): Promise<RuntimeModelScanResult>;
  invalidate(): void;
}
