import { isScannedModelFile } from './is-scanned-model-file.js';
import type { ScannedModelSummary } from './model-scanner.js';

export function findListedModelName(models: readonly ScannedModelSummary[], modelPath: string): string | null {
  return models.find((model) => isScannedModelFile(model, modelPath))?.name ?? null;
}
