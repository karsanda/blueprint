import { Dialog } from '@base-ui/react/dialog'
import { Button } from '@/components/ui/button'
import { dismissFolderClose, useFolderClose } from './closeFolder'

/** The question that closing a Folder asks while something in it works. Mounted once, in the Folder's page. */
export function FolderCloseDialog() {
  const request = useFolderClose((s) => s.request)
  return (
    <Dialog.Root open={request !== null} onOpenChange={(open) => !open && dismissFolderClose()}>
      <Dialog.Portal>
        {/* Above dockview's floating panes (z-index 997). */}
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/40" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-[1000] w-80 -translate-x-1/2 -translate-y-1/2 border border-bp-line bg-bp-sheet p-4 text-bp-ink shadow-lg outline-none">
          <Dialog.Title className="text-sm font-semibold text-bp-head">
            {request ? `Close ${request.name}?` : ''}
          </Dialog.Title>
          <Dialog.Description className="mt-2 space-y-1 text-xs text-bp-muted">
            {request?.lines.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </Dialog.Description>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={dismissFolderClose}>
              Keep it
            </Button>
            <Button
              size="sm"
              onClick={() => {
                dismissFolderClose()
                window.blueprint.confirmCloseFolder()
              }}
            >
              Close Folder
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
