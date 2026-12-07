import ts from 'typescript';

function reexportedSourceNamesOf(declaration) {
  const clause = declaration.exportClause;
  if (clause === undefined || ts.isNamespaceExport(clause)) return null;
  return clause.elements.map((element) => (element.propertyName ?? element.name).text);
}

function importedNamesOf(clause) {
  if (clause === undefined) return [];
  const names = [];
  if (clause.name !== undefined) names.push('default');
  const bindings = clause.namedBindings;
  if (bindings === undefined) return names;
  if (ts.isNamespaceImport(bindings)) return null;
  for (const element of bindings.elements) names.push((element.propertyName ?? element.name).text);
  return names;
}

function stringArgument(node) {
  const [argument] = node.arguments;
  return argument !== undefined && ts.isStringLiteralLike(argument) ? argument.text : null;
}

export function readImports(file, text) {
  const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
  const imports = [];
  const add = (node, specifier, names) => {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    imports.push({ specifier, line: line + 1, column: character + 1, names });
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, importedNamesOf(node.importClause));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, reexportedSourceNamesOf(node));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = stringArgument(node);
      if (specifier !== null) add(node, specifier, null);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const literal = node.argument.literal;
      if (ts.isStringLiteralLike(literal)) add(node, literal.text, null);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return imports;
}
