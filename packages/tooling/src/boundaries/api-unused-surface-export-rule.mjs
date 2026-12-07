import ts from 'typescript';
import { apiFileImports } from './api-file-imports.mjs';
import { apiLocationOf } from './api-location.mjs';

function positionOf(source, node) {
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { line: line + 1, column: character + 1 };
}

function declaredNames(statement) {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.filter(({ name }) => ts.isIdentifier(name)).map(({ name }) => name);
  }
  return statement.name !== undefined && ts.isIdentifier(statement.name) ? [statement.name] : [];
}

function exportSites(graph, index) {
  const source = ts.createSourceFile(index, graph.textOf(index), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const sites = [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (clause === undefined) {
        const specifier = statement.moduleSpecifier;
        const resolved = specifier && ts.isStringLiteralLike(specifier) ? graph.resolve(index, specifier.text) : null;
        if (resolved?.kind !== 'file' || resolved.file === null) continue;
        for (const name of graph.exportedNamesOf(resolved.file)) {
          if (name !== 'default') sites.push({ name, ...positionOf(source, statement) });
        }
      } else if (ts.isNamespaceExport(clause)) {
        sites.push({ name: clause.name.text, ...positionOf(source, clause) });
      } else {
        for (const element of clause.elements) sites.push({ name: element.name.text, ...positionOf(source, element) });
      }
    } else if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some(isExportModifier)) {
      for (const name of declaredNames(statement)) sites.push({ name: name.text, ...positionOf(source, name) });
    }
  }
  return sites;
}

function isExportModifier(modifier) {
  return modifier.kind === ts.SyntaxKind.ExportKeyword;
}

function consumedNames(graph) {
  const consumed = new Map();
  for (const { from, to, entry } of apiFileImports(graph)) {
    if (!to.isModuleIndex || from.module === to.module) continue;
    const names = consumed.get(to.file) ?? new Set();
    consumed.set(to.file, names);
    if (entry.names === null) names.add('*');
    else for (const name of entry.names) names.add(name);
  }
  return consumed;
}

export const apiUnusedSurfaceExportRule = {
  id: 'api-unused-surface-export',
  statement:
    'an API module index exports only names that something outside the module imports; tests and test support count',
  find({ graph }) {
    const consumed = consumedNames(graph);
    const violations = [];
    for (const file of graph.files) {
      const location = apiLocationOf(file);
      if (!location?.isModuleIndex) continue;
      const used = consumed.get(file) ?? new Set();
      if (used.has('*')) continue;
      for (const site of exportSites(graph, file)) {
        if (used.has(site.name)) continue;
        violations.push({
          file,
          line: site.line,
          column: site.column,
          message: `exports ${site.name}, which nothing outside module ${location.module} imports`,
        });
      }
    }
    return violations;
  },
};
