import { createHash } from 'node:crypto';

import type { VisionProbeTarget } from '../application/vision-probe.js';

function fingerprintApiKey(apiKey: string): string {
  return createHash('sha256').update(apiKey, 'utf8').digest('hex');
}

export function visionProbeCacheKey({ apiKey, apiKind, baseUrl, model }: VisionProbeTarget): string {
  return [apiKind, baseUrl, model ?? '', apiKey === null ? '' : fingerprintApiKey(apiKey)].join('\u0000');
}
