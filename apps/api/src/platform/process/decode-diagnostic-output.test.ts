import { describe, expect, it } from 'vitest';

import { decodeDiagnosticOutput } from './decode-diagnostic-output.js';

const REFUSED_BY_A_RUSSIAN_TASKKILL = '8ee8a8a1aaa03a208da520e3a4a0a5e2e1ef20ada0a9e2a820afe0aee6a5e1e1202234372e0d0a';

describe('decodeDiagnosticOutput', () => {
  it('reads what a console tool of a Russian Windows prints in code page 866, which is not valid UTF-8', () => {
    expect(decodeDiagnosticOutput(Buffer.from(REFUSED_BY_A_RUSSIAN_TASKKILL, 'hex'))).toBe(
      'Ошибка: Не удается найти процесс "47.\r\n',
    );
  });

  it.each(['отказ', 'ERROR: Access is denied.', ''])('keeps the UTF-8 text "%s" as it is', (text) => {
    expect(decodeDiagnosticOutput(Buffer.from(text))).toBe(text);
  });
});
