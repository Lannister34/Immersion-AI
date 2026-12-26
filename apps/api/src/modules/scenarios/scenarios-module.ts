import type { ScenarioDetailDto } from '@immersion/contracts/scenarios';
import type { FastifyPluginAsync } from 'fastify';

import { findScenario } from './application/find-scenario.js';
import { getReadableScenario } from './application/get-readable-scenario.js';
import { createScenariosRoutes, type ScenariosRoutesDependencies } from './interface/http/routes.js';

export type ScenariosModuleDependencies = ScenariosRoutesDependencies;

export interface ScenariosModule {
  readonly routes: FastifyPluginAsync;
  findScenario(scenarioId: string): Promise<ScenarioDetailDto | null>;
  getScenario(scenarioId: string): Promise<ScenarioDetailDto>;
}

export function createScenariosModule(dependencies: ScenariosModuleDependencies): ScenariosModule {
  return {
    routes: createScenariosRoutes(dependencies),
    findScenario: (scenarioId) => findScenario(scenarioId, dependencies),
    getScenario: (scenarioId) => getReadableScenario(scenarioId, dependencies),
  };
}
