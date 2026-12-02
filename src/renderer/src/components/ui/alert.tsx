import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const alertVariants = cva(
  'flex items-center gap-3 border-t px-1 pt-2 pb-0.5 text-[length:var(--bp-size-pane)]',
  {
    variants: {
      variant: {
        default: 'border-bp-line-soft text-muted-foreground',
        warning: 'border-bp-wait text-bp-wait',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

function Alert({
  className,
  variant,
  role = 'status',
  ...props
}: ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return (
    <div data-slot="alert" role={role} className={cn(alertVariants({ variant }), className)} {...props} />
  )
}

function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={cn('min-w-0 flex-1', className)} {...props} />
}

export { Alert, AlertDescription }
