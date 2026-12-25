import { ImageMimeTypeSchema } from '@immersion/contracts/fields';
import { describe, expect, it } from 'vitest';

import { imageMimeTypeOfFileName, NEW_IMAGE_FILE_EXTENSION } from './image-file-extensions.js';

describe('imageMimeTypeOfFileName', () => {
  it.each([
    ['a.png', 'image/png'],
    ['a.jpg', 'image/jpeg'],
    ['a.jpeg', 'image/jpeg'],
    ['a.webp', 'image/webp'],
    ['фото 1.PNG', 'image/png'],
  ])('reads the image type of %j from its extension', (fileName, mimeType) => {
    expect(imageMimeTypeOfFileName(fileName)).toBe(mimeType);
  });

  it.each(['', 'a', 'png', 'a.gif', 'a.png.txt', 'a.png.'])('finds no image type in %j', (fileName) => {
    expect(imageMimeTypeOfFileName(fileName)).toBeNull();
  });

  it.each(ImageMimeTypeSchema.options)('reads %s back from the extension a new file of that type gets', (mimeType) => {
    expect(imageMimeTypeOfFileName(`картинка${NEW_IMAGE_FILE_EXTENSION[mimeType]}`)).toBe(mimeType);
  });
});
