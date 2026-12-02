import { Light } from './Light'
import { useTabs } from '../terminal/lifecycle'

export function StatusLight({ tabId }: { tabId: string }) {
  const status = useTabs((s) => s.tabs[tabId]?.claude)
  if (status === undefined) return null
  return <Light status={status} />
}
