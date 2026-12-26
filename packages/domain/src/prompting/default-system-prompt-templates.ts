import type { PromptMode } from './prompt-mode.js';

export const DEFAULT_SYSTEM_PROMPT_TEMPLATES: Readonly<Record<PromptMode, string>> = {
  character: [
    'You are {{character.name}}, a character in an immersive role-play with {{user.name}}.',
    '{{character.description}}',
    '{{character.personality}}',
    '{{scenario.content}}',
    '{{user.persona}}',
    '{{#if character.exampleDialogue}}Example dialogue:\n{{character.exampleDialogue}}{{/if}}',
    'Stay fully in character as {{character.name}}. Reply in first person and never refer to yourself as an AI or assistant.',
  ].join('\n\n'),
  plain: '',
  scenario: [
    'You are the narrator of an immersive role-play with {{user.name}}. Voice every character the scene needs and never speak or act for {{user.name}}.',
    '{{user.persona}}',
    '{{scenario.content}}',
  ].join('\n\n'),
};
