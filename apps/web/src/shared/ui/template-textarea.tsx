import type { TemplateVariableAlias } from '@immersion/contracts/templates';
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react';

import {
  insertTemplatePlaceholder,
  splitTemplateText,
  TEMPLATE_PLACEHOLDER_TITLES,
  templatePlaceholder,
} from '../lib/template-placeholders';

export interface TemplateTextareaProps {
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-label'?: string;
  className?: string;
  disabled?: boolean | undefined;
  id?: string;
  maxLength?: number | undefined;
  name?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  ref?: Ref<HTMLTextAreaElement | null>;
  rows?: number;
  value: string;
  variables?: readonly TemplateVariableAlias[];
}

function placeCaret(element: HTMLTextAreaElement | null, caret: number): void {
  element?.focus();
  element?.setSelectionRange(caret, caret);
}

export function TemplateTextarea({
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  'aria-label': label,
  className = '',
  disabled = false,
  id,
  maxLength,
  name,
  onBlur,
  onChange,
  placeholder,
  ref,
  rows = 4,
  value,
  variables = [],
}: TemplateTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(ref, () => textareaRef.current, []);

  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) {
      return;
    }

    pendingCaretRef.current = null;
    placeCaret(textareaRef.current, Math.min(caret, value.length));
  }, [value]);

  const handleInsert = (token: string) => {
    const element = textareaRef.current;
    const selectionStart = element?.selectionStart ?? value.length;
    const selectionEnd = element?.selectionEnd ?? selectionStart;
    const result = insertTemplatePlaceholder(value, selectionStart, selectionEnd, token);

    if (result.value === value) {
      placeCaret(element, result.caret);
      return;
    }
    if (maxLength !== undefined && result.value.length > Math.max(maxLength, value.length)) return;

    pendingCaretRef.current = result.caret;
    onChange(result.value);
  };

  const syncScroll = () => {
    const element = textareaRef.current;
    const backdrop = backdropRef.current;
    if (element && backdrop) {
      backdrop.scrollTop = element.scrollTop;
      backdrop.scrollLeft = element.scrollLeft;
    }
  };

  return (
    <div className="col gap-4">
      <div className="tpl-field">
        <div aria-hidden="true" className={`textarea tpl-field__backdrop ${className}`} ref={backdropRef}>
          {splitTemplateText(value, variables).map((segment, index) =>
            segment.isPlaceholder ? (
              <mark className="tpl-mark" key={`${index}-${segment.value}`}>
                {segment.value}
              </mark>
            ) : (
              <span key={`${index}-${segment.value}`}>{segment.value}</span>
            ),
          )}
          {'\n'}
        </div>
        <textarea
          aria-describedby={describedBy}
          aria-invalid={invalid}
          aria-label={label}
          autoComplete="off"
          className={`textarea tpl-field__input ${className}`}
          disabled={disabled}
          id={id}
          name={name}
          onBlur={onBlur}
          onChange={(event) => onChange(event.currentTarget.value)}
          onScroll={syncScroll}
          placeholder={placeholder}
          ref={textareaRef}
          rows={rows}
          value={value}
          maxLength={maxLength}
        />
      </div>
      {variables.length > 0 ? (
        <div className="row row--wrapping gap-6">
          <span className="note note--small">Вставить:</span>
          {variables.map((alias) => (
            <button
              className="btn btn--xs mono"
              disabled={disabled}
              key={alias}
              onClick={() => handleInsert(templatePlaceholder(alias))}
              title={TEMPLATE_PLACEHOLDER_TITLES[alias]}
              type="button"
            >
              {templatePlaceholder(alias)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
