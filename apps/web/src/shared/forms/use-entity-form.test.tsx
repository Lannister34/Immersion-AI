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
    await act(() => view.result.current.form.handleSubmit((command) => void submitted.push(command))());

    expect(submitted).toEqual([{ crew: 40, name: 'Маяк' }]);
  });
});
