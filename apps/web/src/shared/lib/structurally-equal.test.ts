import { describe, expect, it } from 'vitest';

import { structurallyEqual } from './structurally-equal';

describe('structurallyEqual', () => {
  it('compares plain objects and arrays by content, whatever the key order', () => {
    expect(structurallyEqual({ a: ['ё', null], b: { c: 1 } }, { b: { c: 1 }, a: ['ё', null] })).toBe(true);
    expect(structurallyEqual({ a: ['ё', null] }, { a: [null, 'ё'] })).toBe(false);
    expect(structurallyEqual({ a: undefined }, { b: undefined })).toBe(false);
    expect(structurallyEqual({}, [])).toBe(false);
    expect(structurallyEqual({}, null)).toBe(false);
  });

  it('tells two files apart and takes one file as equal to itself', () => {
    const avatar = new File(['a'], 'avatar.png');

    expect(structurallyEqual({ avatar }, { avatar })).toBe(true);
    expect(structurallyEqual({ avatar }, { avatar: new File(['b'], 'avatar.png') })).toBe(false);
  });
});
