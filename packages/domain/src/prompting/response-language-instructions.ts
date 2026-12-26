export type PromptResponseLanguage = 'en' | 'none' | 'ru';

export const RESPONSE_LANGUAGE_INSTRUCTIONS: Readonly<Record<PromptResponseLanguage, string>> = {
  en: 'Answer in English unless the user explicitly asks for another language.',
  none: 'Reply in the same language as the user.',
  ru: 'Answer in Russian unless the user explicitly asks for another language.',
};
