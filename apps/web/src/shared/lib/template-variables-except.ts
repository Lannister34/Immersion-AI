import { TEMPLATE_VARIABLE_ALIASES, type TemplateVariableAlias } from '@immersion/contracts/templates';

export function templateVariablesExcept(ownVariable: TemplateVariableAlias): readonly TemplateVariableAlias[] {
  return TEMPLATE_VARIABLE_ALIASES.filter((alias) => alias !== ownVariable);
}
