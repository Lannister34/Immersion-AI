import { act, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { Controller } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { renderHookWithProviders, renderWithProviders } from '../../test-support/render-with-providers';
import { createEditorDraftStore, type EditorDraftStore } from '../drafts/editor-draft-store';
import { useEditorDraft } from '../drafts/use-editor-draft';
import { TextField } from '../ui/text-field';
import { useEditorForm } from './use-editor-form';

interface ShipValues {
  motto: string;
  name: string;
}

interface SavedShip {
  updatedAt: string;
  values: ShipValues;
}

const SHIP_ID = 'shhuna';
const SAVED: SavedShip = { updatedAt: '2026-10-02T09:00:00.000Z', values: { motto: 'Вперёд', name: 'Шхуна' } };
const shipSchema = z.object({ motto: z.string(), name: z.string().trim().min(1) });

function useShipForm(saved: SavedShip) {
  const draft = useEditorDraft<ShipValues>({ entityId: SHIP_ID, kind: 'scenario', savedVersion: saved.updatedAt });
  return { draft, ...useEditorForm({ draft, schema: shipSchema, values: saved.values }) };
}

function mountForm(editorDraftStore: EditorDraftStore, saved: SavedShip = SAVED) {
  return renderHookWithProviders(useShipForm, { editorDraftStore, initialProps: saved });
}

function storeWithDraft(values: ShipValues, baseVersion = SAVED.updatedAt): EditorDraftStore {
  const store = createEditorDraftStore();
  store.write('scenario', SHIP_ID, values, baseVersion);
  return store;
}

describe('useEditorForm', () => {
  it('shows a restored draft as unsaved edits over the saved record and keeps it stored', async () => {
    const store = storeWithDraft({ motto: '', name: 'Бриг' });

    const view = await mountForm(store);

    expect(view.result.current.form.getValues()).toEqual({ motto: '', name: 'Бриг' });
    expect(view.result.current.isDirty).toBe(true);
    expect(view.result.current.draft.notice).toEqual({ conflict: false });
    expect(store.read('scenario', SHIP_ID)?.values).toEqual({ motto: '', name: 'Бриг' });
  });

  it('discard returns a restored draft to the saved record and forgets it', async () => {
    const store = storeWithDraft({ motto: '', name: 'Бриг' });
    const view = await mountForm(store);

    act(() => view.result.current.discard());

    await waitFor(() => expect(view.result.current.form.getValues()).toEqual(SAVED.values));
    expect(view.result.current.isDirty).toBe(false);
    expect(view.result.current.draft.notice).toBeNull();
    expect(store.read('scenario', SHIP_ID)).toBeNull();
  });

  it('keeps every field of a draft of an older version and warns', async () => {
    const newer = { updatedAt: '2026-10-04T09:00:00.000Z', values: { motto: 'Назад', name: 'Шхуна' } };

    const view = await mountForm(storeWithDraft({ motto: 'Вперёд', name: 'Бриг' }), newer);

    expect(view.result.current.form.getValues()).toEqual({ motto: 'Вперёд', name: 'Бриг' });
    expect(view.result.current.draft.notice).toEqual({ conflict: true });
  });

  it('keeps no draft of a clean form, nor one that only adds spaces', async () => {
    const store = storeWithDraft({ motto: 'Вперёд', name: ' Шхуна ' });

    const view = await mountForm(store);

    await waitFor(() => expect(store.read('scenario', SHIP_ID)).toBeNull());
    expect(view.result.current.draft.notice).toBeNull();
    act(() => view.result.current.form.setValue('name', 'Бриг', { shouldDirty: true }));
    expect(store.read('scenario', SHIP_ID)?.values).toEqual({ motto: 'Вперёд', name: 'Бриг' });
    act(() => view.result.current.form.setValue('name', 'Шхуна', { shouldDirty: true }));
    expect(store.read('scenario', SHIP_ID)).toBeNull();
  });

  it('stores what was typed during a save as a draft of the saved version', async () => {
    const store = createEditorDraftStore();
    const view = await mountForm(store);
    act(() => view.result.current.form.setValue('name', ' Бриг ', { shouldDirty: true }));
    await act(() => view.result.current.submit(() => {})());
    act(() => view.result.current.form.setValue('motto', 'Назад', { shouldDirty: true }));

    act(() =>
      view.result.current.rebase({
        entityId: SHIP_ID,
        savedVersion: '2026-10-05T09:00:00.000Z',
        values: { motto: 'Вперёд', name: 'Бриг' },
      }),
    );

    expect(view.result.current.form.getValues()).toEqual({ motto: 'Назад', name: 'Бриг' });
    expect(view.result.current.isDirty).toBe(true);
    expect(store.read('scenario', SHIP_ID)).toEqual({
      baseVersion: '2026-10-05T09:00:00.000Z',
      values: { motto: 'Назад', name: 'Бриг' },
    });
  });

  it('restores a draft when effects run twice', async () => {
    const store = storeWithDraft({ motto: '', name: 'Бриг' });
    function Probe() {
      const { form, isDirty } = useShipForm(SAVED);
      return (
        <>
          <Controller
            control={form.control}
            name="name"
            render={({ field }) => <TextField error={undefined} field={field} id="ship-name" label="имя" />}
          />
          <output>{isDirty ? 'не сохранено' : 'сохранено'}</output>
        </>
      );
    }

    await renderWithProviders(
      <StrictMode>
        <Probe />
      </StrictMode>,
      { editorDraftStore: store },
    );

    expect(screen.getByLabelText<HTMLInputElement>('имя').value).toBe('Бриг');
    expect(screen.getByRole('status').textContent).toBe('не сохранено');
    expect(store.read('scenario', SHIP_ID)?.values).toEqual({ motto: '', name: 'Бриг' });
  });
});
