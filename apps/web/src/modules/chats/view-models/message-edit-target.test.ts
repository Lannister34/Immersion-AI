import { describe, expect, it } from 'vitest';

import { isEditTargetIntact, recordSubmittedContent, startMessageEdit } from './message-edit-target';

const MESSAGES = [{ content: 'Привет! 👋' }, { content: '*кивает* «Здравствуй»' }, { content: '' }];

describe('isEditTargetIntact', () => {
  it('keeps an edit target whose position still holds its content', () => {
    expect(isEditTargetIntact(MESSAGES, startMessageEdit(2, '*кивает* «Здравствуй»'))).toBe(true);
    expect(isEditTargetIntact(MESSAGES, startMessageEdit(3, ''))).toBe(true);
  });

  it('reports an edit target as broken when its position now holds other content', () => {
    const afterEarlierDelete = MESSAGES.slice(1);

    expect(isEditTargetIntact(afterEarlierDelete, startMessageEdit(2, '*кивает* «Здравствуй»'))).toBe(false);
    expect(isEditTargetIntact(MESSAGES, startMessageEdit(1, 'Привет! 👋 '))).toBe(false);
  });

  it('reports an edit target as broken when its position is gone', () => {
    expect(isEditTargetIntact(MESSAGES, startMessageEdit(4, ''))).toBe(false);
    expect(isEditTargetIntact([], startMessageEdit(1, ''))).toBe(false);
    expect(isEditTargetIntact(MESSAGES, startMessageEdit(0, 'Привет! 👋'))).toBe(false);
  });

  it('accepts every content the edit itself submitted, since a failed save may have been applied', () => {
    const firstSave = recordSubmittedContent(startMessageEdit(1, 'Привет!'), 'Привет! 👋');
    const secondSave = recordSubmittedContent(firstSave, 'Привет, Мария!');

    expect(isEditTargetIntact(MESSAGES, firstSave)).toBe(true);
    expect(isEditTargetIntact(MESSAGES, secondSave)).toBe(true);
    expect(isEditTargetIntact([{ content: 'Привет!' }], secondSave)).toBe(true);
  });

  it("still reports content the edit never submitted as somebody else's change", () => {
    const edit = recordSubmittedContent(startMessageEdit(1, 'Привет!'), 'Привет, Мария!');

    expect(isEditTargetIntact(MESSAGES, edit)).toBe(false);
    expect(isEditTargetIntact([], edit)).toBe(false);
  });
});
