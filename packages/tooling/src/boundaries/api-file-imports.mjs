import { apiLocationOf } from './api-location.mjs';

export function apiFileImports(graph) {
  const imports = [];
  for (const file of graph.files) {
    const from = apiLocationOf(file);
    if (from === null) continue;
    for (const entry of graph.importsOf(file)) {
      if (entry.resolved.kind !== 'file' || entry.resolved.file === null) continue;
      const to = apiLocationOf(entry.resolved.file);
      if (to !== null) imports.push({ from, to, entry });
    }
  }
  return imports;
}
