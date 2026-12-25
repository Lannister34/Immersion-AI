import { describe, expect, it } from 'vitest';

import { planMessageEditSave } from './message-edit-save';

describe('planMessageEditSave', () => {
  it('saves the trimmed draft when it differs from the saved content', () => {
    expect(
      planMessageEditSave({
        draft: '  *улыбается* «Да»\n',
        isSaving: false,
        hasSubmitted: false,
        savedContent: '«Да»',
      }),
    ).toEqual({
      content: '*улыбается* «Да»',
      kind: 'save',
    });
  });

  it('closes the editor without saving when the draft is blank or unchanged', () => {
    expect(planMessageEditSave({ draft: ' \n\t', isSaving: false, hasSubmitted: false, savedContent: '«Да»' })).toEqual(
      { kind: 'close' },
    );
    expect(planMessageEditSave({ draft: '«Да» ', isSaving: false, hasSubmitted: false, savedContent: '«Да»' })).toEqual(
      { kind: 'close' },
    );
  });

  it('ignores a repeated save while one is in flight, so the editor stays open and no second save starts', () => {
    expect(planMessageEditSave({ draft: '«Да»', isSaving: true, hasSubmitted: false, savedContent: '«Да»' })).toEqual({
      kind: 'ignore',
    });
    expect(
      planMessageEditSave({ draft: '«Да», конечно', isSaving: true, hasSubmitted: false, savedContent: '«Да»' }),
    ).toEqual({
      kind: 'ignore',
    });
    expect(planMessageEditSave({ draft: '', isSaving: true, hasSubmitted: false, savedContent: '«Да»' })).toEqual({
      kind: 'ignore',
    });
  });

  it.each([
    ['the text the message shows', '«Да»', '«Да»'],
    ['the text the message shows, padded with spaces', ' «Да»\n', '«Да»'],
    ['another text', '«Нет»', '«Да»'],
  ])('sends %s once the edit has submitted something, since the server may hold another one', (_case, draft, savedContent) => {
    expect(planMessageEditSave({ draft, hasSubmitted: true, isSaving: false, savedContent })).toEqual({
      content: draft.trim(),
      kind: 'save',
    });
  });

  it('neither sends nor closes a blank draft once the edit has submitted something', () => {
    expect(planMessageEditSave({ draft: ' \n', hasSubmitted: true, isSaving: false, savedContent: '«Да»' })).toEqual({
      kind: 'ignore',
    });
  });
});
