import { describe, expect, it } from 'vitest';

import { avatarCacheHeaders } from './avatar-cache-headers.js';

const AVATAR = { bytes: Buffer.from('image'), version: 7 };

describe('avatarCacheHeaders', () => {
  it('lets only the URL of the current version be kept without asking again', () => {
    expect(avatarCacheHeaders(AVATAR, '7')['Cache-Control']).toBe('private, max-age=31536000, immutable');
  });

  it.each([undefined, '6', '8', '07', '70'])('makes the browser ask again for version %j', (requestedVersion) => {
    expect(avatarCacheHeaders(AVATAR, requestedVersion)['Cache-Control']).toBe('private, no-cache');
  });

  it('tags the image by its version and size, whatever version was asked for', () => {
    expect(avatarCacheHeaders(AVATAR, '7').ETag).toBe('W/"7-5"');
    expect(avatarCacheHeaders(AVATAR, undefined).ETag).toBe('W/"7-5"');
    expect(avatarCacheHeaders({ ...AVATAR, version: 8 }, '7').ETag).not.toBe('W/"7-5"');
    expect(avatarCacheHeaders({ ...AVATAR, bytes: Buffer.from('image!') }, '7').ETag).not.toBe('W/"7-5"');
  });
});
