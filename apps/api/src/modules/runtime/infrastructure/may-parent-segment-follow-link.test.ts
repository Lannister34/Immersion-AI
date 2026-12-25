import { describe, expect, it } from 'vitest';

import { mayParentSegmentFollowLink } from './may-parent-segment-follow-link.js';

describe('mayParentSegmentFollowLink', () => {
  it('finds a parent segment off Windows, where it opens the parent of a link target', () => {
    expect(mayParentSegmentFollowLink('/данные/ссылка/../модели', 'linux')).toBe(true);
    expect(mayParentSegmentFollowLink('/данные/ссылка/..', 'darwin')).toBe(true);
  });

  it('ignores names that only look like a parent segment', () => {
    expect(mayParentSegmentFollowLink('/данные/..модели/a..b/...', 'linux')).toBe(false);
    expect(mayParentSegmentFollowLink('/данные/имя\\..\\модели', 'linux')).toBe(false);
  });

  it('finds none on Windows, which drops a parent segment as text before it opens the folder', () => {
    expect(mayParentSegmentFollowLink('D:/данные/ссылка/../модели', 'win32')).toBe(false);
    expect(mayParentSegmentFollowLink('D:\\данные\\ссылка\\..\\модели', 'win32')).toBe(false);
  });
});
