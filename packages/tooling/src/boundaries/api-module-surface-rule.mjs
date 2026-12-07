import { apiFileImports } from './api-file-imports.mjs';

export const apiModuleSurfaceRule = {
  id: 'api-module-surface',
  statement: 'a file outside an API module imports only its index, apps/api/src/modules/<module>/index.ts',
  find({ graph }) {
    return apiFileImports(graph)
      .filter(({ from, to }) => to.module !== null && to.module !== from.module && !to.isModuleIndex)
      .map(({ from, to, entry }) => ({
        file: from.file,
        line: entry.line,
        column: entry.column,
        message: `imports ${to.relative}, inside module ${to.module}; import modules/${to.module}/index.ts instead`,
      }));
  },
};
