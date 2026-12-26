import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FileImportButton } from './file-import-button';

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no import input');
  return input;
}

describe('FileImportButton', () => {
  it('opens the file picker of its own input', () => {
    render(<FileImportButton accept=".json" isPending={false} onFile={vi.fn()} />);
    const openPicker = vi.spyOn(fileInput(), 'click');

    fireEvent.click(screen.getByRole('button', { name: 'Импорт' }));

    expect(openPicker).toHaveBeenCalledTimes(1);
    expect(fileInput().accept).toBe('.json');
  });

  it('hands over the picked file and clears the input, so the same file can be picked again', () => {
    const onFile = vi.fn();
    render(<FileImportButton accept=".json" isPending={false} onFile={onFile} />);
    const file = new File(['{}'], 'Побережье.json');
    Object.defineProperty(fileInput(), 'value', { value: 'C:/fakepath/Побережье.json', writable: true });

    fireEvent.change(fileInput(), { target: { files: [file] } });

    expect(onFile.mock.calls).toEqual([[file]]);
    expect(fileInput().value).toBe('');
  });

  it('does nothing when the picker closes without a file', () => {
    const onFile = vi.fn();
    render(<FileImportButton accept=".json" isPending={false} onFile={onFile} />);

    fireEvent.change(fileInput(), { target: { files: [] } });

    expect(onFile).not.toHaveBeenCalled();
  });

  it('is disabled and says so while an import runs', () => {
    render(<FileImportButton accept=".json" isPending onFile={vi.fn()} />);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Импорт…' }).disabled).toBe(true);
    expect(fileInput().disabled).toBe(true);
  });

  it('keeps a label of its own while an import runs', () => {
    render(
      <FileImportButton accept=".png" isPending onFile={vi.fn()}>
        Импорт PNG
      </FileImportButton>,
    );

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Импорт PNG' }).disabled).toBe(true);
  });
});
