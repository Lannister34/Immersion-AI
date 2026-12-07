import { apiFileImports } from './api-file-imports.mjs';
import { API_SERVER_ENTRY } from './boundary-config.mjs';

function violationOf(from, to) {
  if (to.relative === API_SERVER_ENTRY) return 'imports server.ts, the entrypoint, which nothing imports';
  if (from.isTest || from.layer === null || to.layer === null) return null;
  if (to.layer.rank <= from.layer.rank) return null;
  return `imports ${to.relative}: ${from.layer.name} sits below ${to.layer.name} and never imports it`;
}

export const apiLayerRule = {
  id: 'api-layer',
  statement:
    'API layers import downwards only: modules, then composition, then lifecycle/ and app.ts, then server.ts, ' +
    'which nothing imports; tests and test support are exempt except for server.ts',
  find({ graph }) {
    return apiFileImports(graph).flatMap(({ from, to, entry }) => {
      const message = violationOf(from, to);
      return message === null ? [] : [{ file: from.file, line: entry.line, column: entry.column, message }];
    });
  },
};
