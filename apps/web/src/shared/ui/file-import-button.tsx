import { type ChangeEvent, type ReactNode, useRef } from 'react';

import { UploadIcon } from './icons';

export interface FileImportButtonProps {
  accept: string;
  children?: ReactNode;
  isPending: boolean;
  onFile: (file: File) => void;
  title?: string;
}

export function FileImportButton({ accept, children, isPending, onFile, title }: FileImportButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) onFile(file);
  };

  return (
    <>
      <input accept={accept} disabled={isPending} hidden onChange={handleChange} ref={inputRef} type="file" />
      <button
        className="btn"
        disabled={isPending}
        onClick={() => inputRef.current?.click()}
        title={title}
        type="button"
      >
        <UploadIcon size={13} /> {children ?? <span className="btn__label">{isPending ? 'Импорт…' : 'Импорт'}</span>}
      </button>
    </>
  );
}
