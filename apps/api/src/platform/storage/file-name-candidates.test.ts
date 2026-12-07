import { describe, expect, it } from 'vitest';

import { fileNameCandidates } from './file-name-candidates.js';

function countingSuffix(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `s${next}`;
  };
}

describe('fileNameCandidates', () => {
  it('starts with the plain name and adds a suffixed name for each further attempt', () => {
    expect(fileNameCandidates('Эля', '.json', countingSuffix(), 3)).toEqual(['Эля.json', 'Эля-s1.json', 'Эля-s2.json']);
  });

  it('gives eight candidates with random eight-character suffixes by default', () => {
    const [plain, ...suffixed] = fileNameCandidates('Эля', '.json');

    expect(plain).toBe('Эля.json');
    expect(suffixed).toHaveLength(7);
    for (const candidate of suffixed) expect(candidate).toMatch(/^Эля-[0-9a-f]{8}\.json$/u);
  });
});
