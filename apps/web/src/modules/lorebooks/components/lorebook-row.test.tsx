import type { LorebookSummaryDto } from '@immersion/contracts/lorebooks';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { LorebookRow } from './lorebook-row';

const LOREBOOK: LorebookSummaryDto = {
  entryCount: 3,
  id: 'порт.json',
  name: 'Портовый город',
  tags: ['нуар'],
  updatedAt: '2026-10-02T09:00:00.000Z',
};

function askAndConfirm() {
  fireEvent.click(screen.getByTitle('Удалить лорбук'));
  fireEvent.click(screen.getByText('Удалить'));
}

describe('LorebookRow', () => {
  it('shows why a delete failed and keeps asking', async () => {
    stubFetch().mockResolvedValue(
      Response.json({ code: 'lorebook_not_found', message: 'Лорбук не найден.' }, { status: 404 }),
    );
    await renderWithProviders(<LorebookRow lorebook={LOREBOOK} />);

    askAndConfirm();

    expect((await screen.findByRole('alert')).textContent).toBe('Лорбук не найден.');
    expect(screen.getByTitle('Не удалять')).toBeTruthy();
  });

  it('forgets the unsaved editor draft of a deleted lorebook', async () => {
    stubFetch().mockResolvedValue(new Response(null, { status: 204 }));
    const editorDraftStore = createEditorDraftStore();
    editorDraftStore.write('lorebook', LOREBOOK.id, { name: 'Старый порт' }, LOREBOOK.updatedAt);
    await renderWithProviders(<LorebookRow lorebook={LOREBOOK} />, { editorDraftStore });

    askAndConfirm();

    await waitFor(() => expect(editorDraftStore.read('lorebook', LOREBOOK.id)).toBeNull());
  });
});
