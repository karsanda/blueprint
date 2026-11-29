/**
 * Questions Claude Code asks before any hook can fire, as its screen shows them: whether to trust the
 * Folder, and, signed out, the first-run style choice and the login method. Checked on Claude Code
 * 2.1.332. Compared without whitespace and in lower case, so line wrapping and the cursor moves Claude Code
 * draws spaces with do not matter.
 */
const QUESTIONS = [
  'Is this a project you created or one you trust?',
  'Choose the text style that looks best with your terminal',
  'Select login method',
].map(squash)

function squash(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase()
}

/** Whether these screen lines show one of those questions. */
export function asksBeforeHooks(lines: readonly string[]): boolean {
  const screen = squash(lines.join(''))
  return QUESTIONS.some((question) => screen.includes(question))
}
