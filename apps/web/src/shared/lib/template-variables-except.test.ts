import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { describe, expect, it } from 'vitest';

import { templateVariablesExcept } from './template-variables-except';

describe('templateVariablesExcept', () => {
  it('leaves out the variable a field fills and keeps the others in their order', () => {
    expect(templateVariablesExcept('scenario')).toEqual([
      'user',
      'char',
      'description',
      'personality',
      'mesExample',
      'userPersona',
    ]);
    expect(TEMPLATE_VARIABLE_ALIASES).toContain('scenario');
  });
});
