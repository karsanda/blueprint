import { describe, expect, it } from 'vitest'
import type { SavedConversation, StatusSignal } from '../../shared/api'
import { StatusRelay } from './relay'

function setup() {
  const sent: [string, StatusSignal][] = []
  const calls: string[] = []
  const conversations: [string, SavedConversation | null][] = []
  const hook = { onInterrupt: (_sessionId: string): void => undefined }
  const relay = new StatusRelay(
    (tabId, signal) => sent.push([tabId, signal]),
    (cb) => {
      hook.onInterrupt = cb
      return {
        follow: (id, file) => calls.push(`follow ${id} ${file}`),
        unfollow: (id) => calls.push(`unfollow ${id}`),
        unfollowAll: () => calls.push('unfollowAll'),
      }
    },
    (tabId, conversation) => conversations.push([tabId, conversation]),
  )
  return { relay, sent, calls, conversations, interrupt: (id: string) => hook.onInterrupt(id) }
}

const prompt = (id: string, path?: string) => ({
  hook_event_name: 'UserPromptSubmit' as const,
  session_id: id,
  ...(path ? { transcript_path: path } : {}),
})

describe('StatusRelay', () => {
  it("sends a hook's signal to its start's tab", () => {
    const { relay, sent } = setup()
    relay.register('t', 'k1')
    relay.register('u', 'k2')
    relay.hook('k2', { hook_event_name: 'Stop', session_id: 'a' })
    expect(sent).toEqual([['u', { kind: 'stop' }]])
  })

  it('owns the start keys of its current starts only', () => {
    const { relay } = setup()
    relay.register('claude-1', 'k1')
    expect(relay.owns('k1')).toBe(true)
    expect(relay.owns('k2')).toBe(false)
    relay.register('claude-1', 'k2')
    expect(relay.owns('k1')).toBe(false)
    relay.unregister('claude-1')
    expect(relay.owns('k2')).toBe(false)
  })

  it('ignores events from unknown start keys', () => {
    const { relay, sent, calls } = setup()
    relay.hook('zz', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/x.jsonl' })
    expect(sent).toEqual([])
    expect(calls).toEqual([])
  })

  it('a restarted tab ignores its old start and stops following its transcript', () => {
    const { relay, sent, calls } = setup()
    relay.register('t', 'k1')
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    sent.length = 0
    relay.register('t', 'k2')
    relay.hook('k1', { hook_event_name: 'Stop', session_id: 'a' })
    expect(sent).toEqual([])
    expect(calls).toContain('unfollow a')
  })

  it('forgets an unregistered tab: its hooks are ignored and its transcript is unfollowed', () => {
    const { relay, sent, calls } = setup()
    relay.register('t', 'k1')
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    sent.length = 0
    relay.unregister('t')
    relay.hook('k1', { hook_event_name: 'Stop', session_id: 'a' })
    expect(sent).toEqual([])
    expect(calls).toContain('unfollow a')
  })

  it('knows which start key a tab currently has', () => {
    const { relay } = setup()
    relay.register('t', 'k1')
    expect(relay.currentKey('t')).toBe('k1')
    relay.register('t', 'k2')
    expect(relay.currentKey('t')).toBe('k2')
    relay.unregister('t')
    expect(relay.currentKey('t')).toBeUndefined()
  })

  it('follows the transcript from a prompt', () => {
    const { relay, calls } = setup()
    relay.register('t', 'k1')
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/x.jsonl' })
    expect(calls).toEqual(['follow a /x.jsonl'])
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/x.jsonl' })
    expect(calls).toEqual(['follow a /x.jsonl'])
  })

  it('follows the new session after /clear', () => {
    const { relay, sent, calls, interrupt } = setup()
    relay.register('t', 'k1')
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'b', transcript_path: '/b.jsonl' })
    expect(calls).toEqual(['follow a /a.jsonl', 'unfollow a', 'follow b /b.jsonl'])
    sent.length = 0
    interrupt('a')
    expect(sent).toEqual([])
    interrupt('b')
    expect(sent).toEqual([['t', { kind: 'interrupted' }]])
  })

  it('an interrupt reaches the tab that follows the session', () => {
    const { relay, sent, interrupt } = setup()
    relay.register('t', 'k1')
    relay.hook('k1', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    interrupt('other')
    expect(sent).toEqual([['t', { kind: 'prompt' }]])
    interrupt('a')
    expect(sent[1]).toEqual(['t', { kind: 'interrupted' }])
  })

  it('close stops following every transcript', () => {
    const { relay, calls } = setup()
    relay.close()
    expect(calls).toEqual(['unfollowAll'])
  })

  describe('conversations', () => {
    it("a start's first prompt reports its conversation", () => {
      const { relay, conversations } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      expect(conversations).toEqual([['claude-1', { sessionId: 's1', transcript: '/t/s1.jsonl' }]])
    })

    it('a later prompt in the same session reports nothing new', () => {
      const { relay, conversations } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      expect(conversations).toHaveLength(1)
    })

    it('a prompt after /clear reports the new conversation', () => {
      const { relay, conversations } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      relay.hook('k', prompt('s2', '/t/s2.jsonl'))
      expect(conversations[1]).toEqual(['claude-1', { sessionId: 's2', transcript: '/t/s2.jsonl' }])
    })

    it('/clear forgets the conversation until the next prompt, and stops following its transcript', () => {
      const { relay, conversations, calls } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      relay.hook('k', { hook_event_name: 'SessionEnd', session_id: 's1', reason: 'clear' })
      expect(conversations[1]).toEqual(['claude-1', null])
      expect(calls).toContain('unfollow s1')
      relay.hook('k', prompt('s2', '/t/s2.jsonl'))
      expect(conversations[2]).toEqual(['claude-1', { sessionId: 's2', transcript: '/t/s2.jsonl' }])
    })

    it('a session that ends for another reason keeps its conversation', () => {
      const { relay, conversations } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1', '/t/s1.jsonl'))
      relay.hook('k', { hook_event_name: 'SessionEnd', session_id: 's1', reason: 'prompt_input_exit' })
      expect(conversations).toHaveLength(1)
    })

    it('a prompt with no transcript reports nothing', () => {
      const { relay, conversations } = setup()
      relay.register('claude-1', 'k')
      relay.hook('k', prompt('s1'))
      expect(conversations).toEqual([])
    })
  })
})
