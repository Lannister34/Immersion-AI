import ts from 'typescript';
import { calleeName } from '../ast/callee-name.mjs';
import { unwrapExpression } from '../ast/unwrap-expression.mjs';
import { RAW_WRITE_CALLS } from './raw-write-calls.mjs';

const FS_MODULES = new Set(['fs', 'fs/promises', 'node:fs', 'node:fs/promises']);

function importedWriteAliases(source) {
  const aliases = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (!FS_MODULES.has(statement.moduleSpecifier.text) || statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && RAW_WRITE_CALLS.has(imported)) aliases.set(element.name.text, imported);
    }
  }
  return aliases;
}

function writeCallOf(callee, aliases) {
  if (ts.isIdentifier(callee)) return aliases.get(callee.text) ?? null;
  if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) {
    return RAW_WRITE_CALLS.has(callee.argumentExpression.text) ? callee.argumentExpression.text : null;
  }
  const name = calleeName(callee);
  return name !== null && RAW_WRITE_CALLS.has(name) ? name : null;
}

export function findRawFileWrites(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const aliases = importedWriteAliases(source);
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const call = writeCallOf(unwrapExpression(node.expression).value, aliases);
      if (call !== null) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        found.push({ line: line + 1, call });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
