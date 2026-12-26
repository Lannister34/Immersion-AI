import type { ReactNode } from 'react';

interface FilterChipProps {
  children: ReactNode;
  isActive: boolean;
  onClick: () => void;
}

function FilterChip({ children, isActive, onClick }: FilterChipProps) {
  return (
    <button
      aria-pressed={isActive}
      className="filter-chip"
      data-active={isActive ? 'true' : 'false'}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

export interface FilterChipsProps {
  active: readonly string[];
  className?: string;
  onClear: () => void;
  onToggle: (option: string) => void;
  options: readonly (readonly [option: string, count: number, label?: string])[];
}

export function FilterChips({ active, className, onClear, onToggle, options }: FilterChipsProps) {
  if (options.length === 0) return null;

  return (
    <div className={className ? `filters ${className}` : 'filters'}>
      <FilterChip isActive={active.length === 0} onClick={onClear}>
        Все
      </FilterChip>
      {options.map(([option, count, label = option]) => (
        <FilterChip isActive={active.includes(option)} key={option} onClick={() => onToggle(option)}>
          {label} <span className="dim">{count}</span>
        </FilterChip>
      ))}
    </div>
  );
}
