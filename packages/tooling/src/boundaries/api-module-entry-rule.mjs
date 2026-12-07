import ts from 'typescript';
import { apiLocationOf } from './api-location.mjs';

function isReexport(statement) {
  return ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined;
}

export const apiModuleEntryRule = {
  id: 'api-module-entry',
  statement: 'an API module index only re-exports (export ... from); it declares and imports nothing',
  find({ graph }) {
    const violations = [];
    for (const file of graph.files) {
      if (!apiLocationOf(file)?.isModuleIndex) continue;
      const source = ts.createSourceFile(file, graph.textOf(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      for (const statement of source.statements) {
        if (isReexport(statement)) continue;
        const { line, character } = source.getLineAndCharacterOfPosition(statement.getStart(source));
        violations.push({
          file,
          line: line + 1,
          column: character + 1,
          message: 'declares or imports in a module index; move it into a file of the module and re-export it',
        });
      }
    }
    return violations;
  },
};
