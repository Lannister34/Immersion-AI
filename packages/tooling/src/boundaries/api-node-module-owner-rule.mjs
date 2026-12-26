import { apiLocationOf } from './api-location.mjs';
import { API_NODE_MODULE_OWNERS, API_SOURCE_ROOT } from './boundary-config.mjs';

const NODE_SCHEME = /^node:/;

function ownersOf(resolved) {
  if (resolved.kind !== 'external') return null;
  const [name] = resolved.name.replace(NODE_SCHEME, '').split('/');
  return Object.hasOwn(API_NODE_MODULE_OWNERS, name) ? API_NODE_MODULE_OWNERS[name] : null;
}

function messageFor(name, { folders, instead }) {
  const allowed = folders.length === 0 ? 'no API file imports' : `only ${folders.join(' and ')} import`;
  return `imports ${name}, which ${allowed}; ${instead}`;
}

export const apiNodeModuleOwnerRule = {
  id: 'api-node-module-owner',
  statement:
    `child_process is imported only by the folders under ${API_SOURCE_ROOT} that own OS processes, undici only by ` +
    'the outbound HTTP folder and test support, and the process module by no API file; tests and test support count',
  find({ graph }) {
    const violations = [];
    for (const file of graph.files) {
      const location = apiLocationOf(file);
      if (location === null) continue;
      for (const { resolved, line, column } of graph.importsOf(file)) {
        const owners = ownersOf(resolved);
        if (owners === null || owners.folders.some((folder) => location.relative.startsWith(folder))) continue;
        violations.push({ file, line, column, message: messageFor(resolved.name, owners) });
      }
    }
    return violations;
  },
};
