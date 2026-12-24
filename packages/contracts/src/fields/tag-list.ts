import { z } from 'zod';

export const TAG_MAX_LENGTH = 60;
export const TAG_LIST_MAX_COUNT = 50;

export const TagListSchema = z.array(z.string().trim().min(1).max(TAG_MAX_LENGTH)).max(TAG_LIST_MAX_COUNT);
export type TagList = z.infer<typeof TagListSchema>;
