import { onTestFinished, vi } from 'vitest';

export function stubObjectUrls(): void {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(): string {
        return 'blob:image-preview';
      }
      static revokeObjectURL(): void {}
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
}
