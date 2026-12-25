import { apiLayerRule } from './api-layer-rule.mjs';
import { apiModuleDirectionRule } from './api-module-direction-rule.mjs';
import { apiModuleEntryRule } from './api-module-entry-rule.mjs';
import { apiModuleSurfaceRule } from './api-module-surface-rule.mjs';
import { apiNodeModuleOwnerRule } from './api-node-module-owner-rule.mjs';
import { apiUnusedSurfaceExportRule } from './api-unused-surface-export-rule.mjs';
import { contractSchemaTypeRule } from './contract-schema-type-rule.mjs';
import { packageImportsRule } from './package-imports-rule.mjs';
import { packageSubpathRule } from './package-subpath-rule.mjs';

export const BOUNDARY_RULES = [
  apiModuleSurfaceRule,
  apiModuleDirectionRule,
  apiLayerRule,
  apiNodeModuleOwnerRule,
  apiModuleEntryRule,
  apiUnusedSurfaceExportRule,
  packageImportsRule,
  packageSubpathRule,
  contractSchemaTypeRule,
];
