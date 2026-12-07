export const packageSubpathRule = {
  id: 'package-subpath',
  statement: 'an @immersion/<package>/<subpath> import names a key of that package.json exports field',
  find({ graph, packageExports }) {
    const violations = [];
    for (const file of graph.files) {
      for (const entry of graph.importsOf(file)) {
        const { resolved } = entry;
        if (resolved.kind !== 'package') continue;
        const keys = packageExports.get(resolved.package);
        if (keys === undefined) continue;
        const key = resolved.subpath === null ? '.' : `./${resolved.subpath}`;
        if (keys.has(key)) continue;
        violations.push({
          file,
          line: entry.line,
          column: entry.column,
          message: `imports ${entry.specifier}, but packages/${resolved.package}/package.json exports no ${key}`,
        });
      }
    }
    return violations;
  },
};
