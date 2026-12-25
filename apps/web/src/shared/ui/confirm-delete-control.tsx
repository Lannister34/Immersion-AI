import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react';

import { getApiErrorMessage } from '../api/get-api-error-message';
import { TrashIcon, XIcon } from './icons';

export type ConfirmDeleteVariant = 'menu' | 'overlay' | 'row' | 'toolbar';

export interface ConfirmDeleteControlProps {
  actionsAfter?: ReactNode;
  actionsBefore?: ReactNode;
  cancelText?: string;
  cancelTitle?: string;
  confirmLabel: string;
  confirmTitle?: string;
  describeError?: (error: unknown, fallback: string) => string;
  disabled?: boolean;
  error: Error | null;
  errorFallback: string;
  iconSize?: number;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  pendingLabel?: string;
  question?: string;
  triggerLabel: string;
  triggerTitle?: string;
  variant: ConfirmDeleteVariant;
}

const TRIGGER_CLASS_NAMES: Record<ConfirmDeleteVariant, string> = {
  menu: 'menu-item menu-item--danger',
  overlay: 'btn btn--icon btn--xs',
  row: 'btn btn--icon btn--xs',
  toolbar: 'btn',
};

const TRIGGER_ICON_SIZES: Record<ConfirmDeleteVariant, number> = { menu: 16, overlay: 11, row: 11, toolbar: 14 };

interface TriggerTextProps {
  label: string;
  variant: ConfirmDeleteVariant;
}

function TriggerText({ label, variant }: TriggerTextProps) {
  if (variant === 'menu') return label;
  if (variant === 'toolbar') return <span className="btn__label">{label}</span>;
  return null;
}

function ignoreHeldKey(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.repeat) event.preventDefault();
}

export function ConfirmDeleteControl({
  actionsAfter,
  actionsBefore,
  cancelText,
  cancelTitle = 'Не удалять',
  confirmLabel,
  confirmTitle,
  describeError = getApiErrorMessage,
  disabled = false,
  error,
  errorFallback,
  iconSize,
  isPending,
  onCancel,
  onConfirm,
  pendingLabel,
  question,
  triggerLabel,
  triggerTitle,
  variant,
}: ConfirmDeleteControlProps) {
  const [isConfirming, setIsConfirming] = useState(isPending || error !== null);
  const [wasPending, setWasPending] = useState(isPending);
  const deleteButtonRef = useRef<HTMLButtonElement | null>(null);
  const isIconOnly = variant === 'row' || variant === 'overlay';
  const shownIconSize = iconSize ?? TRIGGER_ICON_SIZES[variant];
  const shownPendingLabel = pendingLabel ?? (isIconOnly ? '…' : confirmLabel);

  if (wasPending !== isPending) {
    setWasPending(isPending);
    if (!isPending && error === null) setIsConfirming(false);
  }

  const cancel = () => {
    deleteButtonRef.current?.focus();
    setIsConfirming(false);
    onCancel();
  };

  const askActions = (
    <>
      {actionsBefore}
      <button
        aria-label={isIconOnly ? triggerLabel : undefined}
        className={TRIGGER_CLASS_NAMES[variant]}
        disabled={disabled || isPending}
        key="delete"
        onClick={() => setIsConfirming(true)}
        ref={deleteButtonRef}
        title={triggerTitle ?? (isIconOnly ? triggerLabel : undefined)}
        type="button"
      >
        <TrashIcon size={shownIconSize} /> <TriggerText label={triggerLabel} variant={variant} />
      </button>
      {actionsAfter}
    </>
  );

  const buttonSize = isIconOnly ? ' btn--xs' : '';
  const answerActions = (
    <>
      <button
        className={`btn btn--danger${buttonSize}`}
        disabled={disabled || isPending}
        key="delete"
        onClick={onConfirm}
        onKeyDown={ignoreHeldKey}
        ref={deleteButtonRef}
        title={confirmTitle}
        type="button"
      >
        {isPending ? shownPendingLabel : confirmLabel}
      </button>
      <button
        aria-label={cancelText ? undefined : cancelTitle}
        className={cancelText ? 'btn' : `btn btn--icon${buttonSize}`}
        disabled={isPending}
        onClick={cancel}
        title={cancelText ? undefined : cancelTitle}
        type="button"
      >
        {cancelText ?? (isIconOnly ? <XIcon size={shownIconSize} /> : '✕')}
      </button>
    </>
  );

  return (
    <div
      aria-label={isConfirming ? (question ?? triggerLabel) : undefined}
      className={`confirm-delete confirm-delete--${variant}${isConfirming ? ' confirm-delete--asking' : ''}`}
      role={isConfirming ? 'group' : undefined}
    >
      {isConfirming && question ? <span className="confirm-delete__question">{question}</span> : null}
      <div className="confirm-delete__actions">{isConfirming ? answerActions : askActions}</div>
      {isConfirming && error ? (
        <div className="confirm-delete__error" role="alert">
          {describeError(error, errorFallback)}
        </div>
      ) : null}
    </div>
  );
}
