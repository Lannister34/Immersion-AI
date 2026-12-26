import { TEMPLATE_VARIABLE_ALIASES, type TemplateVariableAlias } from '@immersion/contracts/templates';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { TemplateTextarea } from './template-textarea';

interface EditedFieldProps {
  initial: string;
  variables?: readonly TemplateVariableAlias[];
}

function EditedField({ initial, variables }: EditedFieldProps) {
  const [value, setValue] = useState(initial);

  return <TemplateTextarea id="scene" onChange={setValue} value={value} {...(variables ? { variables } : {})} />;
}

function input(): HTMLTextAreaElement {
  return screen.getByRole<HTMLTextAreaElement>('textbox');
}

function highlightOf(container: HTMLElement) {
  return {
    marks: [...container.querySelectorAll('mark')].map(({ textContent }) => textContent),
    text: container.querySelector('[aria-hidden="true"]')?.textContent,
  };
}

describe('TemplateTextarea', () => {
  it('offers a titled button for every variable of the field', () => {
    render(<EditedField initial="" variables={TEMPLATE_VARIABLE_ALIASES} />);

    expect(screen.getAllByRole('button').map(({ textContent, title }) => [textContent, title])).toEqual([
      ['{{user}}', 'Имя пользователя из профиля'],
      ['{{char}}', 'Имя персонажа чата'],
      ['{{description}}', 'Описание персонажа'],
      ['{{personality}}', 'Личность персонажа'],
      ['{{mesExample}}', 'Примеры диалогов персонажа'],
      ['{{scenario}}', 'Сцена из сценария чата или из карточки'],
      ['{{userPersona}}', 'Описание персоны из профиля'],
    ]);
  });

  it('inserts the variable at the caret, highlights it and moves the caret behind it', () => {
    const { container } = render(<EditedField initial="Это ." variables={TEMPLATE_VARIABLE_ALIASES} />);
    input().setSelectionRange(4, 4);

    fireEvent.click(screen.getByRole('button', { name: '{{userPersona}}' }));

    expect(input().value).toBe('Это {{userPersona}}.');
    expect(input().selectionStart).toBe(19);
    expect(document.activeElement).toBe(input());
    expect(highlightOf(container).marks).toEqual(['{{userPersona}}']);
  });

  it.each([
    '{{user}} и {{User}} в {{ scenario }}\n\n',
    '{{#if userPersona}}да{{/if}} {{{user}}} {{ {{char}} }}{{',
    '😀\t日本  {{char}}\u0301  <b>&amp;</b>\r\nконец',
    '',
  ])('lays the same text under the field, with one more line: %j', (text) => {
    const { container } = render(<EditedField initial={text} variables={TEMPLATE_VARIABLE_ALIASES} />);

    expect(highlightOf(container).text).toBe(`${text}\n`);
  });

  it('offers and highlights nothing in a field without variables', () => {
    const { container } = render(<EditedField initial="{{user}} у причала" />);

    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText('Вставить:')).toBeNull();
    expect(highlightOf(container)).toEqual({ marks: [], text: '{{user}} у причала\n' });
  });
});
