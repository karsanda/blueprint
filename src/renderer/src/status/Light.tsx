import type { ClaudeStatus } from '../../../shared/api'
import './light.css'
import { STATUS_LABEL } from './labels'

/** The small square that shows a Claude session's status: on its tab, and for a whole Folder in the sidebar. */
export function Light({ status, id }: { status: ClaudeStatus; id?: string }) {
  return (
    <span id={id} role="img" aria-label={STATUS_LABEL[status]} data-status={status} className="bp-light" />
  )
}
