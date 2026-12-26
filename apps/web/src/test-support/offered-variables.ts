import { within } from '@testing-library/react';

export function offeredVariables(input: HTMLElement): string[] {
  const field = input.closest<HTMLElement>('.field');

  if (!field) {
    throw new Error('The input is outside a labelled field.');
  }

  return within(field)
    .queryAllByRole('button', { name: /^\{\{/u })
    .map(({ textContent }) => textContent);
}
