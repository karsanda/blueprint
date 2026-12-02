import type { SavedConversation, StatusSignal } from '../../shared/api'
import { type HookInput, signalFromHook } from './hooks'
import { TranscriptFollower } from './transcript'

type Follower = Pick<TranscriptFollower, 'follow' | 'unfollow' | 'unfollowAll'>

/**
 * Turns what Blueprint hears from Claude Code's hooks and transcripts into status signals for the right tab.
 * Its caller routes each hook to the tab by start key, and tells it when a tab's start ends.
 */
export class StatusRelay {
  /** The session whose transcript each tab follows. `/clear` changes it. */
  private readonly sessionByTab = new Map<string, string | undefined>()
  private readonly follower: Follower

  constructor(
    private readonly send: (tabId: string, signal: StatusSignal) => void,
    makeFollower: (onInterrupt: (sessionId: string) => void) => Follower = (onInterrupt) =>
      new TranscriptFollower(onInterrupt),
    private readonly onConversation: (tabId: string, conversation: SavedConversation | null) => void = () =>
      undefined,
  ) {
    this.follower = makeFollower((sessionId) => {
      for (const [tabId, followed] of this.sessionByTab) {
        if (followed === sessionId) this.send(tabId, { kind: 'interrupted' })
      }
    })
  }

  /** Forgets a tab's start: its transcript is no longer followed. */
  forget(tabId: string): void {
    const sessionId = this.sessionByTab.get(tabId)
    if (sessionId !== undefined) this.follower.unfollow(sessionId)
    this.sessionByTab.delete(tabId)
  }

  hook(tabId: string, e: HookInput): void {
    const followed = this.sessionByTab.get(tabId)
    if (e.hook_event_name === 'UserPromptSubmit' && e.transcript_path && followed !== e.session_id) {
      if (followed !== undefined) this.follower.unfollow(followed)
      this.sessionByTab.set(tabId, e.session_id)
      this.follower.follow(e.session_id, e.transcript_path)
      this.onConversation(tabId, { sessionId: e.session_id, transcript: e.transcript_path })
    }
    // `/clear` leaves an empty conversation until the next prompt: resuming it is starting anew.
    if (e.hook_event_name === 'SessionEnd' && e.reason === 'clear') {
      const cleared = this.sessionByTab.get(tabId)
      if (cleared !== undefined) this.follower.unfollow(cleared)
      this.sessionByTab.set(tabId, undefined)
      this.onConversation(tabId, null)
    }
    const signal = signalFromHook(e)
    if (signal) this.send(tabId, signal)
  }

  close(): void {
    this.follower.unfollowAll()
  }
}
