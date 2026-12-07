import ts from 'typescript';
import { hasModifier } from '../ast/has-modifier.mjs';
import { CONTRACTS_SOURCE_ROOT } from './boundary-config.mjs';
import { isTestFile } from './test-file.mjs';

const SCHEMA_NAME = /^(\w+)Schema$/;

function schemaDeclarations(statement) {
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations
    .map(({ name }) => name)
    .filter((name) => ts.isIdentifier(name) && SCHEMA_NAME.test(name.text));
}

function exportedSchemas(source) {
  const declared = new Set();
  const exported = [];
  for (const statement of source.statements) {
    const names = schemaDeclarations(statement);
    for (const name of names) declared.add(name.text);
    if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      for (const name of names) exported.push({ schema: name.text, node: name });
    }
  }
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier !== undefined || statement.isTypeOnly) continue;
    const clause = statement.exportClause;
    if (clause === undefined || !ts.isNamedExports(clause)) continue;
    for (const element of clause.elements) {
      const local = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && declared.has(local) && SCHEMA_NAME.test(element.name.text)) {
        exported.push({ schema: element.name.text, node: element });
      }
    }
  }
  return exported;
}

export const contractSchemaTypeRule = {
  id: 'contract-schema-type',
  statement: 'each exported XSchema declared in packages/contracts/src has an exported type X in the same file',
  find({ graph }) {
    const violations = [];
    for (const file of graph.files) {
      if (!file.startsWith(CONTRACTS_SOURCE_ROOT) || isTestFile(file)) continue;
      const source = ts.createSourceFile(file, graph.textOf(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const { types } = graph.exportsOf(file);
      for (const { schema, node } of exportedSchemas(source)) {
        const typeName = SCHEMA_NAME.exec(schema)[1];
        if (types.has(typeName)) continue;
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        violations.push({
          file,
          line: line + 1,
          column: character + 1,
          message: `exports ${schema} without its type; add export type ${typeName} = z.infer<typeof ${schema}>`,
        });
      }
    }
    return violations;
  },
};
