import { BOUNDARY_RULES } from './boundary-rules.mjs';
import { findModuleEdgeCycle } from './module-edge-cycle.mjs';
import { SourceGraph } from './source-graph.mjs';

function byPosition(left, right) {
  return left.line - right.line || left.column - right.column || left.rule.localeCompare(right.rule);
}

export function findBoundaryViolations({ sources, packageExports, config, GateError }) {
  const cycle = findModuleEdgeCycle(config.apiModuleEdges);
  if (cycle !== null) {
    throw new GateError(`API_MODULE_EDGES has the cycle ${cycle.join(' -> ')}; the module graph stays acyclic`);
  }
  const context = { graph: new SourceGraph(sources), packageExports, config };
  const violations = new Map([...sources.keys()].map((file) => [file, []]));
  for (const rule of BOUNDARY_RULES) {
    for (const { file, line, column, message } of rule.find(context)) {
      violations.get(file).push({ rule: rule.id, line, column, message });
    }
  }
  for (const list of violations.values()) list.sort(byPosition);
  return violations;
}
