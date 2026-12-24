import {
  buildPromptVariableValues,
  type PromptVariableSource,
  renderPromptTemplate,
} from '@immersion/domain/prompting';

export function renderChatGreeting(template: string, source: PromptVariableSource): string {
  return renderPromptTemplate(template, buildPromptVariableValues(source)).output.trim();
}
