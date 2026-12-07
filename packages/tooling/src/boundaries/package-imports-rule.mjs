import { builtinModules } from 'node:module';
import { packageLocationOf } from './package-location.mjs';

const NODE_BUILTINS = new Set(builtinModules);
const APP_PACKAGES = new Set(['api', 'web']);

function isNodeBuiltin(name) {
  return name.startsWith('node:') || NODE_BUILTINS.has(name.split('/')[0]);
}

function violationOf(location, resolved, allowance) {
  if (resolved.kind === 'file') {
    if (resolved.target.startsWith(location.root)) return null;
    return `imports ${resolved.target}, outside packages/${location.package}; a package never imports an app or another package's files`;
  }
  if (resolved.kind === 'package') {
    if (APP_PACKAGES.has(resolved.package))
      return `imports @immersion/${resolved.package}; a package never imports an app`;
    if (allowance === undefined || resolved.package === location.package) return null;
    if (allowance.workspacePackages.includes(resolved.package)) return null;
    return `imports @immersion/${resolved.package}, which ${location.package} may not import`;
  }
  if (allowance === undefined || location.isTest) return null;
  if (isNodeBuiltin(resolved.name)) {
    return allowance.nodeBuiltins ? null : `imports ${resolved.name}; ${location.package} imports no Node module`;
  }
  if (allowance.externals.some((pattern) => pattern.test(resolved.name))) return null;
  return `imports ${resolved.name}, which ${location.package} may not import`;
}

export const packageImportsRule = {
  id: 'package-imports',
  statement:
    'contracts imports only zod, domain imports no package and no Node module (tests aside), and no package imports ' +
    'an app or reaches into another package',
  find({ graph, config }) {
    const violations = [];
    for (const file of graph.files) {
      const location = packageLocationOf(file);
      if (location === null) continue;
      const allowance = config.packageImportAllowances[location.package];
      for (const entry of graph.importsOf(file)) {
        const message = violationOf(location, entry.resolved, allowance);
        if (message !== null) violations.push({ file, line: entry.line, column: entry.column, message });
      }
    }
    return violations;
  },
};
