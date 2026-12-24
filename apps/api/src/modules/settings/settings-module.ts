import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { FastifyPluginAsync } from 'fastify';

import type { LogPort } from '../../platform/logging/log-port.js';
import { resolveSamplerPresetForModel } from './application/active-sampler-preset.js';
import { getProfileUserName } from './application/get-profile-user-name.js';
import { getSettingsOverview } from './application/get-settings-overview.js';
import type { UserSettingsDocument } from './application/user-settings-document.js';
import { SamplerSettingsRepository } from './infrastructure/sampler-settings-repository.js';
import { createSettingsRoutes, type SettingsRoutesDependencies } from './interface/http/routes.js';

export interface SettingsModuleDependencies {
  readonly logger: LogPort;
  readonly userSettings: UserSettingsDocument;
}

export interface SettingsModule {
  readonly routes: FastifyPluginAsync;
  getSettingsOverview(): SettingsOverviewResponse;
  getProfileUserName(): string;
  findSamplerPreset(presetId: string): SamplerPresetSummary | null;
  resolveSamplerPresetForModel(modelName: string | null): SamplerPresetSummary;
}

export function createSettingsModule({ logger, userSettings }: SettingsModuleDependencies): SettingsModule {
  const samplerSettings = new SamplerSettingsRepository({ document: userSettings, logger });
  const dependencies: SettingsRoutesDependencies = { samplerSettings, userSettings };

  return {
    routes: createSettingsRoutes(dependencies),
    getSettingsOverview: () => getSettingsOverview(dependencies),
    getProfileUserName: () => getProfileUserName(dependencies),
    findSamplerPreset: (presetId) => samplerSettings.read().presets.find((preset) => preset.id === presetId) ?? null,
    resolveSamplerPresetForModel: (modelName) =>
      resolveSamplerPresetForModel(getSettingsOverview(dependencies), modelName),
  };
}
