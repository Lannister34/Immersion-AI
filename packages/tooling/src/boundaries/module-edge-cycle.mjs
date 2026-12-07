export function findModuleEdgeCycle(edges) {
  const state = new Map();
  const path = [];
  const visit = (module) => {
    if (state.get(module) === 'done') return null;
    if (state.get(module) === 'open') return [...path.slice(path.indexOf(module)), module];
    state.set(module, 'open');
    path.push(module);
    for (const target of edges[module] ?? []) {
      const cycle = visit(target);
      if (cycle !== null) return cycle;
    }
    path.pop();
    state.set(module, 'done');
    return null;
  };
  for (const module of Object.keys(edges)) {
    const cycle = visit(module);
    if (cycle !== null) return cycle;
  }
  return null;
}
