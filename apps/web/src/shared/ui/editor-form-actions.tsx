import type { ReactNode } from 'react';

export interface EditorFormActionsProps {
  children?: ReactNode;
  disabled: boolean;
  formId: string;
  isDirty: boolean;
  isNew: boolean;
  isSaving: boolean;
  onCancel: () => void;
}

export function EditorFormActions({
  children,
  disabled,
  formId,
  isDirty,
  isNew,
  isSaving,
  onCancel,
}: EditorFormActionsProps) {
  const submitLabel = isNew ? 'Создать' : 'Сохранить';

  return (
    <>
      <button className="btn" disabled={disabled || !isDirty} onClick={onCancel} type="button">
        Отменить
      </button>
      {children}
      <button className="btn btn--primary" disabled={disabled || !isDirty} form={formId} type="submit">
        {isSaving ? 'Сохраняем…' : submitLabel}
      </button>
    </>
  );
}
