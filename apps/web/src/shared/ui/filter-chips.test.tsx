import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FilterChips } from './filter-chips';

const OPTIONS = [
  ['море', 2],
  ['Все', 1],
] as const;

function pressedNames(): (string | null)[] {
  return screen.getAllByRole('button', { pressed: true }).map((chip) => chip.textContent);
}

describe('FilterChips', () => {
  it('presses the active options and names the one that was clicked', () => {
    const onToggle = vi.fn();
    render(<FilterChips active={['море']} onClear={vi.fn()} onToggle={onToggle} options={OPTIONS} />);
    expect(pressedNames()).toEqual(['море 2']);

    fireEvent.click(screen.getByRole('button', { name: 'море 2' }));

    expect(onToggle.mock.calls).toEqual([['море']]);
  });

  it('shows a label in place of the option and tells two options of one label apart', () => {
    const onToggle = vi.fn();
    const namesakes = [
      ['a.json', 2, 'Лиара'],
      ['b.json', 1, 'Лиара'],
    ] as const;
    render(<FilterChips active={['b.json']} onClear={vi.fn()} onToggle={onToggle} options={namesakes} />);
    expect(pressedNames()).toEqual(['Лиара 1']);

    fireEvent.click(screen.getByRole('button', { name: 'Лиара 2' }));

    expect(onToggle.mock.calls).toEqual([['a.json']]);
  });

  it('presses «Все» when nothing is active and keeps it apart from an option of the same name', () => {
    const onClear = vi.fn();
    const onToggle = vi.fn();
    render(<FilterChips active={[]} onClear={onClear} onToggle={onToggle} options={OPTIONS} />);
    expect(pressedNames()).toEqual(['Все']);

    fireEvent.click(screen.getByRole('button', { name: 'Все' }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Все 1' }));
    expect(onToggle.mock.calls).toEqual([['Все']]);
  });

  it('shows nothing when there is nothing to filter by', () => {
    const { container } = render(<FilterChips active={[]} onClear={vi.fn()} onToggle={vi.fn()} options={[]} />);

    expect(container.childElementCount).toBe(0);
  });
});
