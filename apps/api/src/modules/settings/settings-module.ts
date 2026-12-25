import type { SamplerPresetSummary, SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { FastifyPluginAsync } from 'fastify';

import type { LogPort } from '../../platform/logging/log-port.js';
import { getSettingsOverview } from './application/get-settings-overview.js';
import {
  resolveSamplerPresetForModel,
  type SamplerPresetResolution,
} from './application/resolve-sampler-preset-for-model.js';
import { toSettingsSamplerOverview } from './application/settings-sampler-overview.js';
import type { UserSettingsDocument } from './application/user-settings-document.js';
import { ProfileSettingsRepository } from './infrastructure/profile-settings-repository.js';
import { SamplerSettingsRepository } from './infrastructure/sampler-settings-repository.js';
import { StoredSettingsReader } from './infrastructure/stored-settings-reader.js';
import { createSettingsRoutes } from './interface/http/routes.js';

export interface SettingsModuleDependencies {
  readonly logger: LogPort;
  readonly userSettings: UserSettingsDocument;
}

export interface SettingsModule {
  readonly routes: FastifyPluginAsync;
  getSettingsOverview(): SettingsOverviewResponse;
  getProfileUserName(): string;
  findSamplerPreset(presetId: string): SamplerPresetSummary | null;
  resolveSamplerPresetForModel(modelName: string | null): SamplerPresetResolution;
}

export function createSettingsModule({ logger, userSettings }: SettingsModuleDependencies): SettingsModule {
  const profileSettings = new ProfileSettingsRepository({ document: userSettings, logger });
  const samplerSettings = new SamplerSettingsRepository({ document: userSettings, logger });
  const settingsReader = new StoredSettingsReader({ document: userSettings, profileSettings, samplerSettings });

  return {
    routes: createSettingsRoutes({ profileSettings, samplerSettings, settingsReader }),
    getSettingsOverview: () => getSettingsOverview({ settingsReader }),
    getProfileUserName: () => profileSettings.read().userName,
    findSamplerPreset: (presetId) => samplerSettings.read().presets.find((preset) => preset.id === presetId) ?? null,
    resolveSamplerPresetForModel: (modelName) =>
      resolveSamplerPresetForModel(toSettingsSamplerOverview(samplerSettings.read()), modelName),
  };
}
