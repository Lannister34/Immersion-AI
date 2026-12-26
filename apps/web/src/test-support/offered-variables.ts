import { within } from '@testing-library/react';

export function offeredVariables(input: HTMLElement): string[] {
  const field = input.closest('.tpl-field')?.parentElement;

  if (!field) {
    throw new Error('The input is not a template field.');
  }

  return within(field)
    .queryAllByRole('button', { name: /^\{\{/u })
    .map(({ textContent }) => textContent);
}
