import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { dismissFolderClose, useFolderClose } from './closeFolder'

export function FolderCloseDialog() {
  const request = useFolderClose((s) => s.request)
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && dismissFolderClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{request ? `Close ${request.name}?` : ''}</DialogTitle>
          <DialogDescription className="space-y-1">
            {request?.lines.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
