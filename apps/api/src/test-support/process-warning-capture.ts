import { onTestFinished, vi } from 'vitest';

export function captureProcessWarnings(): readonly string[] {
  const warnings: string[] = [];
  const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation((warning) => {
    warnings.push(String(warning));
  });
  onTestFinished(() => emitWarning.mockRestore());

  return warnings;
}
