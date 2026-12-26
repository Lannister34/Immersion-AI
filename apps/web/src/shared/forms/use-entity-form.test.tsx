import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decimalTextSchema } from './decimal-text';
import { useEntityForm } from './use-entity-form';

interface ShipValues {
  crew: string;
  name: string;
}

const shipSchema = z.object({
  crew: decimalTextSchema(z.number().int().nonnegative()),
  name: z.string().trim().min(1),
});

function renderShipForm(initial: ShipValues) {
  return renderHook(({ values }) => useEntityForm({ schema: shipSchema, values }), {
    initialProps: { values: initial },
  });
}

interface CargoValues {
  hold: { limit: string; unlimited: boolean };
  name: string;
}

const cargoSchema = z.object({
  hold: z.object({ limit: decimalTextSchema(z.number().int().positive()), unlimited: z.boolean() }),
  name: z.string().trim().min(1),
});

function renderCargoForm(initial: CargoValues) {
  return renderHook(({ values }) => useEntityForm({ schema: cargoSchema, values }), {
    initialProps: { values: initial },
  });
}

describe('useEntityForm', () => {
  it('a save that canonicalizes values leaves the form clean after rebase', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });

    act(() => view.result.current.form.setValue('crew', ' 40 ', { shouldDirty: true }));
    act(() => view.result.current.form.setValue('name', 'Шхуна ', { shouldDirty: true }));
    expect(view.result.current.isDirty).toBe(true);

    const saved = { crew: '40', name: 'Шхуна' };
    view.rerender({ values: saved });
    act(() => view.result.current.rebase(saved));

    await waitFor(() => expect(view.result.current.form.getValues()).toEqual(saved));
    expect(view.result.current.isDirty).toBe(false);
  });

  it('rebase keeps the fields edited after the submit and takes the saved value for the rest', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });
    act(() => view.result.current.form.setValue('name', ' Шхуна ', { shouldDirty: true }));
    await act(() => view.result.current.submit(() => {})());
    act(() => view.result.current.form.setValue('crew', '40', { shouldDirty: true }));

    act(() => view.result.current.rebase({ crew: '12', name: 'Шхуна' }));

    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '40', name: 'Шхуна' }));
    expect(view.result.current.isDirty).toBe(true);

    view.rerender({ values: { crew: '30', name: 'Гавань' } });
    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '40', name: 'Гавань' }));

    act(() => view.result.current.discard());
    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '30', name: 'Гавань' }));
  });

  it('rebase keeps a nested field edited after the submit and takes the saved value for its sibling', async () => {
    const view = renderCargoForm({ hold: { limit: '600', unlimited: false }, name: 'Маяк' });
    act(() => view.result.current.form.setValue('hold.limit', ' 700 ', { shouldDirty: true }));
    await act(() => view.result.current.submit(() => {})());
    act(() => view.result.current.form.setValue('hold.unlimited', true, { shouldDirty: true }));

    const saved = { hold: { limit: '700', unlimited: false }, name: 'Маяк' };
    act(() => view.result.current.rebase(saved));

    await waitFor(() => expect(view.result.current.form.getValues('hold')).toEqual({ limit: '700', unlimited: true }));
    expect(view.result.current.isDirty).toBe(true);

    act(() => view.result.current.discard());
    await waitFor(() => expect(view.result.current.form.getValues()).toEqual(saved));
  });

  it('rebase keeps a nested field that was submitted and then edited again', async () => {
    const view = renderCargoForm({ hold: { limit: '600', unlimited: false }, name: 'Маяк' });
    act(() => view.result.current.form.setValue('hold.limit', '700', { shouldDirty: true }));
    await act(() => view.result.current.submit(() => {})());
    act(() => view.result.current.form.setValue('hold.limit', '800', { shouldDirty: true }));

    act(() => view.result.current.rebase({ hold: { limit: '700', unlimited: false }, name: 'Маяк' }));

    await waitFor(() => expect(view.result.current.form.getValues('hold.limit')).toBe('800'));
    expect(view.result.current.isDirty).toBe(true);
  });

  it('new server values replace untouched fields and keep edited ones', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });

    act(() => view.result.current.form.setValue('name', 'Шхуна', { shouldDirty: true }));
    view.rerender({ values: { crew: '30', name: 'Гавань' } });

    await waitFor(() => expect(view.result.current.form.getValues('crew')).toBe('30'));
    expect(view.result.current.form.getValues('name')).toBe('Шхуна');
    expect(view.result.current.isDirty).toBe(true);
  });

  it('text that parses to the saved command is clean', () => {
    const view = renderShipForm({ crew: '600', name: 'Маяк' });

    act(() => view.result.current.form.setValue('crew', '600,0', { shouldDirty: true }));
    act(() => view.result.current.form.setValue('name', ' Маяк', { shouldDirty: true }));

    expect(view.result.current.isDirty).toBe(false);
  });

  it('an untouched form is clean from its first render', () => {
    const seen: boolean[] = [];
    renderHook(() => {
      const entity = useEntityForm({ schema: shipSchema, values: { crew: '12', name: 'Маяк' } });
      seen.push(entity.isDirty);
      return entity;
    });

    expect(seen).not.toContain(true);
  });

  it('discard returns every field to the baseline and leaves the form clean', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });

    act(() => view.result.current.form.setValue('crew', '', { shouldDirty: true }));
    act(() => view.result.current.form.setValue('name', 'Шхуна', { shouldDirty: true }));
    act(() => view.result.current.discard());

    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '12', name: 'Маяк' }));
    expect(view.result.current.isDirty).toBe(false);
  });

  it('an invalid draft is dirty', () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });

    act(() => view.result.current.form.setValue('crew', '', { shouldDirty: true }));

    expect(view.result.current.isDirty).toBe(true);
  });

  it('submits the parsed command, not the form text', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });
    const submitted: unknown[] = [];

    act(() => view.result.current.form.setValue('crew', '0040', { shouldDirty: true }));
    await act(() => view.result.current.submit((command) => void submitted.push(command))());

    expect(submitted).toEqual([{ crew: 40, name: 'Маяк' }]);
  });

  it('adopt takes the given version whole, even over edits made after a submit that failed', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });
    act(() => view.result.current.form.setValue('name', 'Шхуна', { shouldDirty: true }));
    await act(() => view.result.current.submit(() => {})());
    act(() => view.result.current.form.setValue('crew', '40', { shouldDirty: true }));

    act(() => view.result.current.adopt({ crew: '30', name: 'Гавань' }));

    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '30', name: 'Гавань' }));
    expect(view.result.current.isDirty).toBe(false);
  });

  it('restore shows edits over the baseline, which a refetch and a discard still return to', async () => {
    const view = renderShipForm({ crew: '12', name: 'Маяк' });

    act(() => view.result.current.restore({ crew: '12', name: '' }));

    await waitFor(() => expect(view.result.current.form.getValues('name')).toBe(''));
    expect(view.result.current.isDirty).toBe(true);

    view.rerender({ values: { crew: '30', name: 'Гавань' } });
    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '30', name: '' }));

    act(() => view.result.current.discard());
    await waitFor(() => expect(view.result.current.form.getValues()).toEqual({ crew: '30', name: 'Гавань' }));
    expect(view.result.current.isDirty).toBe(false);
  });
});
