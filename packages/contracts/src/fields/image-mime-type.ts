import { z } from 'zod';

export const ImageMimeTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);
export type ImageMimeType = z.infer<typeof ImageMimeTypeSchema>;
