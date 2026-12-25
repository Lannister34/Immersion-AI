import type { VisionSupport } from '@immersion/contracts/generation';
import type { ProviderApiKind, ProviderType } from '@immersion/contracts/providers';

export interface VisionProbeTarget {
  apiKey: string | null;
  apiKind: ProviderApiKind;
  baseUrl: string;
  model: string | null;
  provider?: ProviderType | null;
}

export interface VisionProbe {
  getVisionSupport(target: VisionProbeTarget): Promise<VisionSupport>;
}
