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
        'relative flex w-panel-gutter items-center justify-center bg-transparent focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-hidden aria-[orientation=horizontal]:h-panel-gutter aria-[orientation=horizontal]:w-full',
        // The grab area is the whole gutter; what shows is a hairline thumb, and only while
        // the pointer is on it or the panel is being dragged.
        'before:pointer-events-none before:absolute before:inset-y-2 before:w-0.5 before:rounded-full before:bg-transparent before:transition-colors before:duration-150',
        'aria-[orientation=horizontal]:before:inset-x-2 aria-[orientation=horizontal]:before:inset-y-auto aria-[orientation=horizontal]:before:h-0.5 aria-[orientation=horizontal]:before:w-auto',
        // Neutral ink, never the accent: a gutter is chrome, not part of the map or photos.
        'hover:before:bg-black/15 data-[separator=active]:before:bg-black/25',
        'dark:hover:before:bg-white/15 dark:data-[separator=active]:before:bg-white/25',
        className,
      )}
      {...props}
    />
  )
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
