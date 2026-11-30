import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'
import { cn } from '@/lib/utils'

/** A row of toggles where one is on, as a segmented switch. */
function ToggleGroup({ className, ...props }: ToggleGroupPrimitive.Props) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      className={cn('inline-flex items-center', className)}
      {...props}
    />
  )
}

function ToggleGroupItem({ className, ...props }: TogglePrimitive.Props) {
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(
        '-ml-px inline-flex items-center border border-bp-line-faint px-2 py-0.5 text-[length:var(--bp-size-label)] font-semibold tracking-[0.1em] text-muted-foreground uppercase outline-none first:ml-0 hover:text-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring/60 data-[pressed]:z-10 data-[pressed]:border-bp-line data-[pressed]:bg-bp-sel data-[pressed]:text-bp-head',
        className,
      )}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
