import { describe, expect, it } from 'vitest'
import { asksBeforeHooks } from './screen'

describe('asksBeforeHooks', () => {
  it('sees the question whether to trust the Folder, however it wraps', () => {
    const screen = [
      ' Quick safety check: Is this a project you created or one you trust? (Like your',
      ' own code, a well-known open source project, or work from your team).',
      ' ❯ 1. No, exit',
      '   2. Yes, I trust this folder',
    ]
    expect(asksBeforeHooks(screen)).toBe(true)
    expect(asksBeforeHooks([' Is this a project you created or one', ' you trust?'])).toBe(true)
  })

  it('sees the login method and the first-run style choice of a signed-out Claude Code', () => {
    expect(asksBeforeHooks([' Select login method:', ' 1. Claude account with subscription'])).toBe(true)
    expect(asksBeforeHooks([' Choose the text style that looks best with your terminal'])).toBe(true)
  })

  it('sees nothing on an ordinary screen', () => {
    expect(asksBeforeHooks([' ✻ Welcome to Claude Code!', ' > ', ''])).toBe(false)
    expect(asksBeforeHooks([])).toBe(false)
  })
})
