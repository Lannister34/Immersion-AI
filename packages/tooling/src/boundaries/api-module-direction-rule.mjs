import { apiFileImports } from './api-file-imports.mjs';

export const apiModuleDirectionRule = {
  id: 'api-module-direction',
  statement:
    'an API module imports another module, type-only imports included, only along an edge of API_MODULE_EDGES ' +
    'in packages/tooling/src/boundaries/boundary-config.mjs',
  find({ graph, config }) {
    return apiFileImports(graph)
      .filter(({ from, to }) => from.module !== null && to.module !== null && from.module !== to.module)
      .filter(({ from, to }) => !(config.apiModuleEdges[from.module] ?? []).includes(to.module))
      .map(({ from, to, entry }) => ({
        file: from.file,
        line: entry.line,
        column: entry.column,
        message: `adds the module edge ${from.module} -> ${to.module}, which API_MODULE_EDGES does not allow`,
      }));
  },
};
