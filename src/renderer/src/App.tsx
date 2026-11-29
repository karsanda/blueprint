import { Workspace } from './workspace/Workspace'

/** A Folder's page, laid by main over the shell page's Folder area. */
export function App() {
  return (
    <div className="bp-grid h-full">
      <Workspace />
    </div>
  )
}
