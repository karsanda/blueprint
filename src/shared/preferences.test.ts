import { describe, expect, it } from 'vitest'
import { isPreferencesPatch, parseClaudeOptions } from './preferences'

describe('parseClaudeOptions', () => {
  it('splits on spaces', () => {
    expect(parseClaudeOptions('  --model opus   --verbose ')).toEqual({
      ok: true,
      args: ['--model', 'opus', '--verbose'],
    })
  })

  it('keeps quoted spaces and empty quotes', () => {
    expect(parseClaudeOptions(`--append-system-prompt "Be brief, please" --x '' a\\ b`)).toEqual({
      ok: true,
      args: ['--append-system-prompt', 'Be brief, please', '--x', '', 'a b'],
    })
  })

  it('reads an escaped quote inside double quotes', () => {
    expect(parseClaudeOptions('"say \\"hi\\""')).toEqual({ ok: true, args: ['say "hi"'] })
  })

  it('expands nothing', () => {
    expect(parseClaudeOptions('$HOME ~ *')).toEqual({ ok: true, args: ['$HOME', '~', '*'] })
  })

  it('takes nothing as no options', () => {
    expect(parseClaudeOptions('   ')).toEqual({ ok: true, args: [] })
  })

  it('refuses an open quote', () => {
    expect(parseClaudeOptions('--model "opus')).toEqual({
      ok: false,
      problem: 'A double quote is not closed.',
    })
  })

  it.each(['--resume', '-r', '--session-id=x', '--settings', '-c', '--continue', '-p', '--print'])(
    'refuses %s, which Blueprint sets itself',
    (option) => {
      expect(parseClaudeOptions(`--model opus ${option}`)).toEqual({
        ok: false,
        problem: expect.stringContaining(option.split('=')[0] ?? option),
      })
    },
  )
})

describe('isPreferencesPatch', () => {
  it('takes known keys of the right type', () => {
    expect(isPreferencesPatch({ textSize: 'larger', notifications: false, claudeOptions: '--x' })).toBe(true)
    expect(isPreferencesPatch({})).toBe(true)
  })

  it('refuses unknown keys and wrong types', () => {
    expect(isPreferencesPatch({ textSize: 'huge' })).toBe(false)
    expect(isPreferencesPatch({ notifications: 'no' })).toBe(false)
    expect(isPreferencesPatch({ other: 1 })).toBe(false)
    expect(isPreferencesPatch(null)).toBe(false)
    expect(isPreferencesPatch({ claudeOptions: 'x'.repeat(2001) })).toBe(false)
  })
})
