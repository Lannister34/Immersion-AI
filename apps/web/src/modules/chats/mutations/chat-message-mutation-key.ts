export function chatMessageMutationKey(chatId: string): readonly ['chats', 'messages', string] {
  return ['chats', 'messages', chatId] as const;
}
