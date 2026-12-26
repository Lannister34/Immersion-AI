import { TEMPLATE_VARIABLE_ALIASES, type TemplateVariableAlias } from '@immersion/contracts/templates';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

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

  it('gives the field back the caret when the inserted variable replaces the same text', () => {
    render(<EditedField initial="Это {{user}}." variables={TEMPLATE_VARIABLE_ALIASES} />);
    input().setSelectionRange(4, 12);

    fireEvent.click(screen.getByRole('button', { name: '{{user}}' }));

    expect(input().value).toBe('Это {{user}}.');
    expect(document.activeElement).toBe(input());
    expect([input().selectionStart, input().selectionEnd]).toEqual([12, 12]);
  });

  it.each([
    { inserted: 'Это{{user}}', limit: 11, name: 'fills the field to its limit', selection: [3, 3], value: 'Это' },
    { inserted: null, limit: 10, name: 'is refused one character over the limit', selection: [3, 3], value: 'Это' },
    {
      inserted: '{{user}} и ещё',
      limit: 5,
      name: 'may shorten a stored text that is over the limit',
      selection: [0, 13],
      value: 'Имя персонажа и ещё',
    },
  ] as const)('an inserted variable $name', ({ inserted, limit, selection: [start, end], value }) => {
    const onChange = vi.fn();
    render(
      <TemplateTextarea maxLength={limit} onChange={onChange} value={value} variables={TEMPLATE_VARIABLE_ALIASES} />,
    );
    input().setSelectionRange(start, end);

    fireEvent.click(screen.getByRole('button', { name: '{{user}}' }));

    expect(onChange.mock.calls).toEqual(inserted === null ? [] : [[inserted]]);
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

  it('gives both layers the class of the caller, so that its font moves the highlight with the text', () => {
    const { container } = render(
      <TemplateTextarea className="mono prompt" id="scene" onChange={vi.fn()} value="{{user}}" />,
    );

    expect(input().classList.contains('prompt')).toBe(true);
    expect(container.querySelector('[aria-hidden="true"]')?.classList.contains('prompt')).toBe(true);
  });

  it('hands the form the textarea itself, with its name, its blur and its error', () => {
    const ref = createRef<HTMLTextAreaElement | null>();
    const onBlur = vi.fn();
    render(
      <TemplateTextarea
        aria-describedby="scene-error"
        aria-invalid
        aria-label="Сцена"
        id="scene"
        name="scene"
        onBlur={onBlur}
        onChange={vi.fn()}
        ref={ref}
        value=""
      />,
    );
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Сцена' });
    fireEvent.blur(field);

    expect(ref.current).toBe(field);
    expect(field.name).toBe('scene');
    expect(field.getAttribute('aria-describedby')).toBe('scene-error');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(onBlur).toHaveBeenCalledOnce();
  });

  it('offers and highlights nothing in a field without variables', () => {
    const { container } = render(<EditedField initial="{{user}} у причала" />);

    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryByText('Вставить:')).toBeNull();
    expect(highlightOf(container)).toEqual({ marks: [], text: '{{user}} у причала\n' });
  });
});
