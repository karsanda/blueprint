/**
 * Asked before any hook can fire, as of Claude Code 2.1.332. Compared squashed, since Claude Code wraps lines
 * and draws some spaces as cursor moves.
 */
const QUESTIONS = [
  'Is this a project you created or one you trust?',
  'Choose the text style that looks best with your terminal',
  'Select login method',
].map(squash)

function squash(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase()
}

export function asksBeforeHooks(lines: readonly string[]): boolean {
  const screen = squash(lines.join(''))
  return QUESTIONS.some((question) => screen.includes(question))
}
