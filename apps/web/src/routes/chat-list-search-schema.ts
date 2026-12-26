import { z } from 'zod';

export const ChatListSearchSchema = z.object({
  characterId: z.string().trim().min(1).optional().catch(undefined),
  free: z.literal(true).optional().catch(undefined),
});
export type ChatListSearch = z.output<typeof ChatListSearchSchema>;
