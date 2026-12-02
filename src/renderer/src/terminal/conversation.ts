import type { DockviewApi } from 'dockview-react'
import { conversationParams, isClaudeTab } from './tab'

export function installConversationSaving(api: DockviewApi): () => void {
  return window.blueprint.onConversation((tabId, conversation) => {
    if (!isClaudeTab(tabId)) return
    api.getPanel(tabId)?.api.updateParameters(conversationParams(conversation))
  })
}
