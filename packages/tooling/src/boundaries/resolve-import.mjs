import path from 'node:path';

const WORKSPACE_PACKAGE = /^@immersion\/([^/]+)(?:\/(.+))?$/;
const SCRIPT_EXTENSION = /\.jsx?$/;
const SOURCE_EXTENSIONS = ['.ts', '.tsx'];

function candidatesFor(target) {
  const match = SCRIPT_EXTENSION.exec(target);
  if (match !== null) {
    const stem = target.slice(0, match.index);
    return [target, ...SOURCE_EXTENSIONS.map((extension) => `${stem}${extension}`)];
  }
  return [
    target,
    ...SOURCE_EXTENSIONS.map((extension) => `${target}${extension}`),
    ...SOURCE_EXTENSIONS.map((extension) => `${target}/index${extension}`),
  ];
}

export function resolveImport(from, specifier, files) {
  const workspace = WORKSPACE_PACKAGE.exec(specifier);
  if (workspace !== null) return { kind: 'package', package: workspace[1], subpath: workspace[2] ?? null };
  if (!specifier.startsWith('.')) return { kind: 'external', name: specifier };
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  const file = candidatesFor(target).find((candidate) => files.has(candidate)) ?? null;
  return { kind: 'file', file, target };
}
