export const TEMPLATE_VARIABLE_ALIASES = [
  'user',
  'char',
  'description',
  'personality',
  'mesExample',
  'scenario',
  'userPersona',
] as const;

export type TemplateVariableAlias = (typeof TEMPLATE_VARIABLE_ALIASES)[number];

export const TEMPLATE_VARIABLE_KEYS = {
  char: 'character.name',
  description: 'character.description',
  mesExample: 'character.exampleDialogue',
  personality: 'character.personality',
  scenario: 'scenario.content',
  user: 'user.name',
  userPersona: 'user.persona',
} as const satisfies Record<TemplateVariableAlias, string>;
