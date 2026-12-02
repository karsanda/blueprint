import { describe, expect, it } from 'vitest'
import { conversationParams, isTerminalPanel, TabNumbers, tabKind, terminalPanel } from './tab'

describe('TabNumbers', () => {
  it('follows the only Claude tab', () => {
    const next = new TabNumbers().next('claude', ['claude-1'])
    expect([next.id, next.title]).toEqual(['claude-2', 'Claude 2'])
  })
  it('ignores tabs that are not Claude', () => {
    expect(new TabNumbers().next('claude', ['claude-1', 'shell-1']).id).toBe('claude-2')
  })
  it('never reissues the number of a closed session', () => {
    const numbers = new TabNumbers()
    expect(numbers.next('claude', ['claude-1']).id).toBe('claude-2')
    // claude-2 closed: only claude-1 is open.
    expect(numbers.next('claude', ['claude-1']).id).toBe('claude-3')
    numbers.used('claude-7')
    expect(numbers.next('claude', ['claude-1']).id).toBe('claude-8')
  })
  it('counts on from the highest open number', () => {
    expect(new TabNumbers().next('claude', ['claude-1', 'claude-2', 'claude-4']).id).toBe('claude-5')
  })
  it('a shell follows the only shell, and never reissues a closed shell number', () => {
    const numbers = new TabNumbers()
    const next = numbers.next('shell', ['claude-1', 'shell-1'])
    expect([next.id, next.title]).toEqual(['shell-2', 'Shell 2'])
    numbers.used('shell-3')
    expect(numbers.next('shell', ['shell-1']).id).toBe('shell-4')
  })
  it('each kind counts apart', () => {
    const numbers = new TabNumbers()
    numbers.used('shell-5')
    expect(numbers.next('claude', ['claude-1', 'shell-5']).id).toBe('claude-2')
  })
})

describe('tabKind', () => {
  it('names terminal tabs only', () => {
    expect(tabKind('claude-3')).toBe('claude')
    expect(tabKind('shell-12')).toBe('shell')
    for (const id of ['changes', 'shell-', 'shellx-1', 'shell-1a']) expect(tabKind(id)).toBeUndefined()
  })
})

describe('terminalPanel', () => {
  it('calls the first tab of a kind by its kind, and later ones by number', () => {
    expect(terminalPanel('claude', 1)).toEqual({
      id: 'claude-1',
      component: 'terminal',
      title: 'Claude',
      params: { kind: 'claude' },
      renderer: 'always',
    })
    expect(terminalPanel('shell', 1).title).toBe('Shell')
    expect(terminalPanel('shell', 4).title).toBe('Shell 4')
  })
})

describe('isTerminalPanel', () => {
  it('accepts every panel a new tab makes, restored as dockview gives it back', () => {
    const numbers = new TabNumbers()
    for (const panel of [
      terminalPanel('claude', 1),
      terminalPanel('shell', 1),
      numbers.next('claude', ['claude-1']),
      numbers.next('shell', ['shell-1']),
    ]) {
      expect(isTerminalPanel(panel)).toBe(true)
      expect(isTerminalPanel({ ...panel, params: { ...panel.params, ...conversationParams(null) } })).toBe(
        true,
      )
    }
  })

  it('refuses a panel that is not the terminal its id names', () => {
    expect(isTerminalPanel({ id: 'claude-1', component: 'terminal', params: { kind: 'shell' } })).toBe(false)
    expect(isTerminalPanel({ id: 'claude-1', component: 'changes', params: { kind: 'claude' } })).toBe(false)
    expect(isTerminalPanel({ id: 'claude-1', component: 'terminal' })).toBe(false)
    expect(isTerminalPanel({ id: 'changes', component: 'terminal', params: { kind: 'claude' } })).toBe(false)
  })
})

describe('conversationParams', () => {
  it('saves a conversation, and forgets it for a new one', () => {
    const saved = { sessionId: 's', transcript: '/t/s.jsonl' }
    expect(conversationParams(saved)).toEqual({ conversation: saved })
    expect(conversationParams(null)).toEqual({ conversation: undefined })
  })
})
