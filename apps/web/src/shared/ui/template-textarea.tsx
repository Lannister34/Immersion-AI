import type { TemplateVariableAlias } from '@immersion/contracts/templates';
import { useEffect, useRef } from 'react';

import {
  insertTemplatePlaceholder,
  splitTemplateText,
  TEMPLATE_PLACEHOLDER_TITLES,
  templatePlaceholder,
} from '../lib/template-placeholders';

export interface TemplateTextareaProps {
  disabled?: boolean;
  id: string;
  maxLength?: number;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  value: string;
  variables?: readonly TemplateVariableAlias[];
}

export function TemplateTextarea({
  disabled = false,
  id,
  maxLength,
  onChange,
  placeholder,
  rows = 4,
  value,
  variables = [],
}: TemplateTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) {
      return;
    }

    pendingCaretRef.current = null;
    const element = textareaRef.current;
    element?.focus();
    const safeCaret = Math.min(caret, value.length);
    element?.setSelectionRange(safeCaret, safeCaret);
  }, [value]);

  const handleInsert = (token: string) => {
    const element = textareaRef.current;
    const selectionStart = element?.selectionStart ?? value.length;
    const selectionEnd = element?.selectionEnd ?? selectionStart;
    const result = insertTemplatePlaceholder(value, selectionStart, selectionEnd, token);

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
        <div aria-hidden="true" className="textarea tpl-field__backdrop" ref={backdropRef}>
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
          autoComplete="off"
          className="textarea tpl-field__input"
          disabled={disabled}
          id={id}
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
