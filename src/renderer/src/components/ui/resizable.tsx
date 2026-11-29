import type { ComponentProps } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { cn } from '@/lib/utils'

function ResizablePanelGroup({ className, ...props }: ComponentProps<typeof Group>) {
  return (
    <Group data-slot="resizable-panel-group" className={cn('flex h-full w-full', className)} {...props} />
  )
}

function ResizablePanel(props: ComponentProps<typeof Panel>) {
  return <Panel data-slot="resizable-panel" {...props} />
}

/**
 * A 1px rule between two panels, with a wider hit area. It brightens while hovered, focused or dragged, and
 * with the keyboard on it, its hit area shows as a band.
 */
function ResizableHandle({ className, ...props }: ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="resizable-handle"
      className={cn(
        'relative flex w-px shrink-0 items-center justify-center bg-bp-line-faint outline-none',
        'after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2',
        'hover:bg-bp-line focus-visible:bg-bp-line data-[separator=active]:bg-bp-line data-[separator=hover]:bg-bp-line',
        'focus-visible:after:bg-bp-sel',
        'aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full',
        'aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:inset-y-auto',
        'aria-[orientation=horizontal]:after:top-1/2 aria-[orientation=horizontal]:after:left-0',
        'aria-[orientation=horizontal]:after:h-2 aria-[orientation=horizontal]:after:w-full',
        'aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2',
        className,
      )}
      {...props}
    />
  )
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
