import { cn } from '@renderer/lib/utils'
import * as ResizablePrimitive from 'react-resizable-panels'

function ResizablePanelGroup({ className, ...props }: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      // The library clips the group at its own edge (`overflow: hidden`), which would cut
      // the cards' shadows off at the group's boundary instead of letting them fade.
      className={cn(
        'flex h-full w-full overflow-visible! aria-[orientation=vertical]:flex-col',
        className,
      )}
      {...props}
    />
  )
}

function ResizablePanel({ className, ...props }: ResizablePrimitive.PanelProps) {
  return (
    <ResizablePrimitive.Panel
      data-slot="resizable-panel"
      // The library's own content wrapper sets `overflow: auto`, which clips a card's
      // shadow at the panel edge. The panels own their scrolling, so let it paint.
      className={cn('overflow-visible!', className)}
      {...props}
    />
  )
}

function ResizableHandle({ className, ...props }: ResizablePrimitive.SeparatorProps) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        // A transparent gutter: the group's background shows between the cards.
        'relative flex w-panel-gutter items-center justify-center rounded-full bg-transparent focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-hidden aria-[orientation=horizontal]:h-panel-gutter aria-[orientation=horizontal]:w-full data-[separator=hover]:bg-ring/25 data-[separator=active]:bg-ring/40',
        className,
      )}
      {...props}
    />
  )
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
