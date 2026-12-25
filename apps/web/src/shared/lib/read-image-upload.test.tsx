import { describe, expect, it } from 'vitest';

import { readImageUpload } from './read-image-upload';

describe('readImageUpload', () => {
  it('returns the base64 content and the type of an image', async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'маяк.png', { type: 'image/png' });

    await expect(readImageUpload(file)).resolves.toEqual({ contentBase64: 'iVBORw==', mimeType: 'image/png' });
  });

  it('rejects a file whose type the upload does not take', async () => {
    const file = new File(['GIF89a'], 'маяк.gif', { type: 'image/gif' });

    await expect(readImageUpload(file)).rejects.toThrow();
  });
});
