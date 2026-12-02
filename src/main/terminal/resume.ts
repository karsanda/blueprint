import { basename, isAbsolute } from 'node:path'
import type { SavedConversation } from '../../shared/api'

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Only a UUID, never text that could pass as a flag. */
export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID.test(value)
}

export function resumable(value: unknown, exists: (path: string) => boolean): value is SavedConversation {
  if (typeof value !== 'object' || value === null) return false
  if (!('sessionId' in value) || !('transcript' in value)) return false
  const { sessionId, transcript } = value
  return (
    isSessionId(sessionId) &&
    typeof transcript === 'string' &&
    isAbsolute(transcript) &&
    basename(transcript) === `${sessionId}.jsonl` &&
    exists(transcript)
  )
}
