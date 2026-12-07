import ts from 'typescript';
import { hasModifier } from '../ast/has-modifier.mjs';

function bindingNames(name, names) {
  if (ts.isIdentifier(name)) {
    names.push(name.text);
    return names;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) bindingNames(element.name, names);
  }
  return names;
}

function declaredNames(statement) {
  if (ts.isVariableStatement(statement)) {
    const names = statement.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name, []));
    return { values: names, types: [] };
  }
  const name = statement.name?.text;
  if (name === undefined) return { values: [], types: [] };
  if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))
    return { values: [], types: [name] };
  if (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) {
    return { values: [name], types: [name] };
  }
  if (ts.isFunctionDeclaration(statement)) return { values: [name], types: [] };
  return { values: [], types: [] };
}

function localDeclarations(source) {
  const values = new Set();
  const types = new Set();
  for (const statement of source.statements) {
    const declared = declaredNames(statement);
    for (const name of declared.values) values.add(name);
    for (const name of declared.types) types.add(name);
  }
  return { values, types };
}

function moduleSpecifierOf(statement) {
  const specifier = statement.moduleSpecifier;
  return specifier !== undefined && ts.isStringLiteralLike(specifier) ? specifier.text : null;
}

function addListedExport(exports, local, element, typeOnly, reexported) {
  const name = element.name.text;
  const localName = (element.propertyName ?? element.name).text;
  const known = !reexported && (local.values.has(localName) || local.types.has(localName));
  const isValue = !typeOnly && (!known || local.values.has(localName));
  const isType = !known || local.types.has(localName) || !isValue;
  if (isValue) exports.values.add(name);
  if (isType) exports.types.add(name);
}

export function readExports(file, text) {
  const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
  const local = localDeclarations(source);
  const exports = { values: new Set(), types: new Set(), stars: [] };

  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      const specifier = moduleSpecifierOf(statement);
      const clause = statement.exportClause;
      if (clause === undefined) {
        if (specifier !== null) exports.stars.push(specifier);
      } else if (ts.isNamespaceExport(clause)) {
        (statement.isTypeOnly ? exports.types : exports.values).add(clause.name.text);
      } else {
        for (const element of clause.elements) {
          addListedExport(exports, local, element, statement.isTypeOnly || element.isTypeOnly, specifier !== null);
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      exports.values.add('default');
    } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
        exports.values.add('default');
        continue;
      }
      const declared = declaredNames(statement);
      for (const name of declared.values) exports.values.add(name);
      for (const name of declared.types) exports.types.add(name);
    }
  }
  return exports;
}
