import type { ProviderMode } from '@immersion/contracts/providers';

import {
  type GenerationAvailabilityInput,
  type GenerationAvailabilityViewModel,
  toGenerationAvailabilityViewModel,
} from './generation-availability';
import { describeVisionSupport, type VisionSupportViewModel } from './vision-support';

export interface GenerationReadinessViewModel {
  availability: GenerationAvailabilityViewModel;
  mode: ProviderMode | undefined;
  reportedVision: VisionSupportViewModel;
  vision: VisionSupportViewModel;
}

export function toGenerationReadiness(input: GenerationAvailabilityInput): GenerationReadinessViewModel {
  const availability = toGenerationAvailabilityViewModel(input);
  const reportedVision = describeVisionSupport(input.readiness?.visionSupport);

  return {
    availability,
    mode: input.readiness?.mode,
    reportedVision,
    vision: availability.isBlocked ? describeVisionSupport('model-not-ready') : reportedVision,
  };
}
