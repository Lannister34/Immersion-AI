import type { Ref } from 'react';

export interface FieldBinding<TElement extends HTMLElement> {
  name: string;
  onBlur: () => void;
  onChange: (value: string) => void;
  ref: Ref<TElement | null>;
  value: string;
}
