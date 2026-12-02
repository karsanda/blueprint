import { Light } from './Light'
import { useTabs } from '../terminal/lifecycle'

/** The small square on a Claude tab that shows its status. Shell tabs have none. */
export function StatusLight({ tabId }: { tabId: string }) {
  const status = useTabs((s) => s.tabs[tabId]?.claude)
  if (status === undefined) return null
  return <Light status={status} />
}
