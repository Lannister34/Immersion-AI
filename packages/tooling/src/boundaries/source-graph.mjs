import { readExports } from './read-exports.mjs';
import { readImports } from './read-imports.mjs';
import { resolveImport } from './resolve-import.mjs';

export class SourceGraph {
  #sources;
  #files;
  #imports = new Map();
  #exports = new Map();
  #exportedNames = new Map();

  constructor(sources) {
    this.#sources = sources;
    this.#files = new Set(sources.keys());
  }

  get files() {
    return [...this.#files];
  }

  textOf(file) {
    return this.#sources.get(file);
  }

  resolve(from, specifier) {
    return resolveImport(from, specifier, this.#files);
  }

  importsOf(file) {
    let imports = this.#imports.get(file);
    if (imports === undefined) {
      imports = readImports(file, this.#sources.get(file)).map((entry) => ({
        ...entry,
        resolved: this.resolve(file, entry.specifier),
      }));
      this.#imports.set(file, imports);
    }
    return imports;
  }

  exportsOf(file) {
    let exports = this.#exports.get(file);
    if (exports === undefined) {
      exports = readExports(file, this.#sources.get(file));
      this.#exports.set(file, exports);
    }
    return exports;
  }

  exportedNamesOf(file, visiting = new Set()) {
    const cached = this.#exportedNames.get(file);
    if (cached !== undefined) return cached;
    if (visiting.has(file) || !this.#files.has(file)) return new Set();
    visiting.add(file);
    const exports = this.exportsOf(file);
    const names = new Set([...exports.values, ...exports.types]);
    for (const specifier of exports.stars) {
      const resolved = this.resolve(file, specifier);
      if (resolved.kind !== 'file' || resolved.file === null) continue;
      for (const name of this.exportedNamesOf(resolved.file, visiting)) {
        if (name !== 'default') names.add(name);
      }
    }
    visiting.delete(file);
    this.#exportedNames.set(file, names);
    return names;
  }
}
