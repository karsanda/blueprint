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
  it("sends a hook's signal to its tab", () => {
    const { relay, sent } = setup()
    relay.hook('u', { hook_event_name: 'Stop', session_id: 'a' })
    expect(sent).toEqual([['u', { kind: 'stop' }]])
  })

  it('forgetting a tab stops following its transcript, and its interrupts reach no tab', () => {
    const { relay, sent, calls, interrupt } = setup()
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    sent.length = 0
    relay.forget('t')
    expect(calls).toContain('unfollow a')
    interrupt('a')
    expect(sent).toEqual([])
  })

  it('a tab started again follows its new transcript from its first prompt', () => {
    const { relay, calls, conversations } = setup()
    relay.hook('t', prompt('a', '/a.jsonl'))
    relay.forget('t')
    relay.hook('t', prompt('a', '/a.jsonl'))
    expect(calls).toEqual(['follow a /a.jsonl', 'unfollow a', 'follow a /a.jsonl'])
    expect(conversations).toHaveLength(2)
  })

  it('follows the transcript from a prompt', () => {
    const { relay, calls } = setup()
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/x.jsonl' })
    expect(calls).toEqual(['follow a /x.jsonl'])
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/x.jsonl' })
    expect(calls).toEqual(['follow a /x.jsonl'])
  })

  it('follows the new session after /clear', () => {
    const { relay, sent, calls, interrupt } = setup()
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'b', transcript_path: '/b.jsonl' })
    expect(calls).toEqual(['follow a /a.jsonl', 'unfollow a', 'follow b /b.jsonl'])
    sent.length = 0
    interrupt('a')
    expect(sent).toEqual([])
    interrupt('b')
    expect(sent).toEqual([['t', { kind: 'interrupted' }]])
  })

  it('an interrupt reaches the tab that follows the session', () => {
    const { relay, sent, interrupt } = setup()
    relay.hook('t', { hook_event_name: 'UserPromptSubmit', session_id: 'a', transcript_path: '/a.jsonl' })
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
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      expect(conversations).toEqual([['claude-1', { sessionId: 's1', transcript: '/t/s1.jsonl' }]])
    })

    it('a later prompt in the same session reports nothing new', () => {
      const { relay, conversations } = setup()
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      expect(conversations).toHaveLength(1)
    })

    it('a prompt after /clear reports the new conversation', () => {
      const { relay, conversations } = setup()
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      relay.hook('claude-1', prompt('s2', '/t/s2.jsonl'))
      expect(conversations[1]).toEqual(['claude-1', { sessionId: 's2', transcript: '/t/s2.jsonl' }])
    })

    it('/clear forgets the conversation until the next prompt, and stops following its transcript', () => {
      const { relay, conversations, calls } = setup()
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      relay.hook('claude-1', { hook_event_name: 'SessionEnd', session_id: 's1', reason: 'clear' })
      expect(conversations[1]).toEqual(['claude-1', null])
      expect(calls).toContain('unfollow s1')
      relay.hook('claude-1', prompt('s2', '/t/s2.jsonl'))
      expect(conversations[2]).toEqual(['claude-1', { sessionId: 's2', transcript: '/t/s2.jsonl' }])
    })

    it('a session that ends for another reason keeps its conversation', () => {
      const { relay, conversations } = setup()
      relay.hook('claude-1', prompt('s1', '/t/s1.jsonl'))
      relay.hook('claude-1', { hook_event_name: 'SessionEnd', session_id: 's1', reason: 'prompt_input_exit' })
      expect(conversations).toHaveLength(1)
    })

    it('a prompt with no transcript reports nothing', () => {
      const { relay, conversations } = setup()
      relay.hook('claude-1', prompt('s1'))
      expect(conversations).toEqual([])
    })
  })
})
