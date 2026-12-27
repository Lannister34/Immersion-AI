import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatListQueryKey } from '../../chats/data';
import { characterListQueryKey } from '../queries/character-list-query';
import { CharacterDeleteControl } from './character-delete-control';

const CHARACTER_ID = 'шкипер.json';

function askAndConfirm() {
  fireEvent.click(screen.getByTitle('Удалить карточку'));
  fireEvent.click(screen.getByTitle('Удалить карточку без возможности восстановления'));
}

describe('CharacterDeleteControl', () => {
  it.each(['overlay', 'row'] as const)('the %s shows why a delete failed and keeps the draft', async (variant) => {
    stubFetch().mockResolvedValue(
      Response.json({ code: 'character_not_found', message: 'Персонаж не найден.' }, { status: 404 }),
    );
    const editorDraftStore = createEditorDraftStore();
    editorDraftStore.write('character', CHARACTER_ID, { name: 'Боцман' }, null);
    await renderWithProviders(<CharacterDeleteControl characterId={CHARACTER_ID} variant={variant} />, {
      editorDraftStore,
    });

    askAndConfirm();

    expect((await screen.findByRole('alert')).textContent).toBe('Персонаж не найден.');
    expect(editorDraftStore.read('character', CHARACTER_ID)).not.toBeNull();
  });

  it('a deleted character loses its draft and its waiting avatar, and marks the character and chat lists stale', async () => {
    stubFetch().mockResolvedValue(new Response(null, { status: 204 }));
    const editorDraftStore = createEditorDraftStore();
    editorDraftStore.write('character', CHARACTER_ID, { name: 'Боцман' }, null);
    editorDraftStore.write('character-avatar', CHARACTER_ID, { failure: null, file: new File([], 'a.png') }, null);
    const { queryClient } = await renderWithProviders(
      <CharacterDeleteControl characterId={CHARACTER_ID} variant="row" />,
      { editorDraftStore },
    );
    queryClient.setQueryData(characterListQueryKey, { items: [] });
    queryClient.setQueryData(chatListQueryKey, { items: [] });

    askAndConfirm();

    await waitFor(() => expect(editorDraftStore.read('character', CHARACTER_ID)).toBeNull());
    expect(editorDraftStore.read('character-avatar', CHARACTER_ID)).toBeNull();
    expect(queryClient.getQueryState(characterListQueryKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(chatListQueryKey)?.isInvalidated).toBe(true);
  });
});
