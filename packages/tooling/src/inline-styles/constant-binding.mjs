import ts from 'typescript';
import { mayChangeContents } from './changing-contents.mjs';

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : bindingNames(element.name)));
}

function declaresName(name, wanted) {
  return name !== undefined && bindingNames(name).includes(wanted);
}

function bindingOfDeclarationList(list, wanted) {
  const declaration = list.declarations.find(({ name }) => declaresName(name, wanted));
  if (declaration === undefined) return undefined;
  const isConstant = (list.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const;
  const isWhole = ts.isIdentifier(declaration.name) && declaration.initializer !== undefined;
  return isConstant && isWhole && !mayChangeContents(declaration)
    ? { kind: 'local', initializer: declaration.initializer }
    : null;
}

function importsName({ importClause }, wanted) {
  if (importClause === undefined) return false;
  if (importClause.name?.text === wanted) return true;
  const { namedBindings } = importClause;
  if (namedBindings === undefined) return false;
  if (ts.isNamespaceImport(namedBindings)) return namedBindings.name.text === wanted;
  return namedBindings.elements.some(({ name }) => name.text === wanted);
}

function bindingOfStatement(statement, wanted) {
  if (ts.isVariableStatement(statement)) return bindingOfDeclarationList(statement.declarationList, wanted);
  if (ts.isImportDeclaration(statement)) return importsName(statement, wanted) ? { kind: 'imported' } : undefined;
  if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) {
    return statement.name?.text === wanted ? null : undefined;
  }
  return undefined;
}

function bindingOfScope(scope, wanted) {
  if (ts.isFunctionLike(scope)) {
    return scope.parameters.some(({ name }) => declaresName(name, wanted)) ? null : undefined;
  }
  if (ts.isCatchClause(scope)) return declaresName(scope.variableDeclaration?.name, wanted) ? null : undefined;
  if (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) {
    const { initializer } = scope;
    if (initializer === undefined || !ts.isVariableDeclarationList(initializer)) return undefined;
    return initializer.declarations.some(({ name }) => declaresName(name, wanted)) ? null : undefined;
  }
  const statements = ts.isCaseBlock(scope)
    ? scope.clauses.flatMap((clause) => [...clause.statements])
    : scope.statements;
  for (const statement of statements ?? []) {
    const binding = bindingOfStatement(statement, wanted);
    if (binding !== undefined) return binding;
  }
  return undefined;
}

export function constantBindingOf(identifier) {
  for (let scope = identifier.parent; scope !== undefined; scope = scope.parent) {
    const binding = bindingOfScope(scope, identifier.text);
    if (binding !== undefined) return binding;
  }
  return null;
}
