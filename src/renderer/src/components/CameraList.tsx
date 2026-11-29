import type { CameraTimeLabel } from '@renderer/lib/cameraStats'
import { cn } from '@renderer/lib/utils'
import type { CameraSummary } from '@shared/library'
import { useState } from 'react'

interface CameraListProps {
  cameras: CameraSummary[]
  timeLabels: Map<string, CameraTimeLabel>
  total: number
  selectedKey: string | null
  onSelect: (key: string | null) => void
  onRename: (key: string, name: string) => Promise<void>
}

export function CameraList({
  cameras,
  timeLabels,
  total,
  selectedKey,
  onSelect,
  onRename,
}: CameraListProps): React.JSX.Element {
  return (
    <ul className="flex flex-col gap-0.5" aria-label="Camera list">
      <li>
        <button
          type="button"
          aria-pressed={selectedKey === null}
          onClick={() => onSelect(null)}
          className={rowClass(selectedKey === null)}
        >
          <span className="flex-1 truncate">All cameras</span>
          <CountBadge count={total} />
        </button>
      </li>
      {cameras.map((camera) => (
        <CameraRow
          key={camera.key}
          camera={camera}
          time={timeLabels.get(camera.key)}
          selected={camera.key === selectedKey}
          onSelect={() => onSelect(camera.key === selectedKey ? null : camera.key)}
          onRename={(name) => onRename(camera.key, name)}
        />
      ))}
    </ul>
  )
}

const rowClass = (selected: boolean): string =>
  cn(
    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none',
    'focus-visible:ring-[3px] focus-visible:ring-ring/50',
    // A selected row keeps its tint on hover: the pointer must not hide what is selected.
    selected ? 'bg-primary/10 font-medium' : 'hover:bg-accent',
  )

function CameraRow({
  camera,
  time,
  selected,
  onSelect,
  onRename,
}: {
  camera: CameraSummary
  time: CameraTimeLabel | undefined
  selected: boolean
  onSelect: () => void
  onRename: (name: string) => Promise<void>
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(camera.name)
  const [error, setError] = useState<string | null>(null)
  const renamed = camera.name !== camera.defaultName

  const openMenu = async (): Promise<void> => {
    const action = await window.stecknadel.cameraMenu({ key: camera.key })
    if (action !== 'rename') return
    setDraft(camera.name)
    setError(null)
    setEditing(true)
  }

  const commit = async (): Promise<void> => {
    if (draft.trim() === camera.name) {
      setEditing(false)
      return
    }
    try {
      await onRename(draft)
      setError(null)
      setEditing(false)
    } catch {
      setError('Couldn’t save the name')
    }
  }

  return (
    <li data-testid="camera" data-camera-key={camera.key}>
      {editing ? (
        <form
          className="px-2 py-1"
          onSubmit={(e) => {
            e.preventDefault()
            void commit()
          }}
        >
          <input
            // biome-ignore lint/a11y/noAutofocus: focus moves into the field the user just asked to edit
            autoFocus
            aria-label={`Name for ${camera.defaultName}`}
            value={draft}
            maxLength={100}
            placeholder={camera.defaultName}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDraft(camera.name)
                setError(null)
                setEditing(false)
              }
            }}
            className="h-7 w-full rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          {error && <p className="mt-1 text-destructive text-xs">{error}</p>}
        </form>
      ) : (
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          onContextMenu={(e) => {
            e.preventDefault()
            void openMenu()
          }}
          onKeyDown={(e) => {
            // The keyboard's context-menu key, and Shift+F10 where the OS maps it.
            if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
              e.preventDefault()
              void openMenu()
            }
          }}
          className={rowClass(selected)}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            {/* The count shares the name's line, so the two centers line up at any font size. */}
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate" data-testid="camera-name">
                {camera.name}
              </span>
              <CountBadge count={camera.count} />
            </span>
            {renamed && (
              <span className="truncate font-normal text-muted-foreground text-xs">
                {camera.defaultName}
              </span>
            )}
            {time && (
              <span
                data-testid="camera-time-label"
                className="truncate font-normal text-muted-foreground text-xs"
              >
                {time.text}
                {time.unconfirmed && (
                  <span className="text-amber-700 dark:text-amber-400"> · unconfirmed</span>
                )}
              </span>
            )}
            <span className="mt-1 flex flex-wrap gap-1">
              {camera.formats.map((format) => (
                <Badge key={format}>{format}</Badge>
              ))}
              {camera.recordsOffsets && !time?.fromPhotos && <Badge>Records offsets</Badge>}
            </span>
          </span>
        </button>
      )}
    </li>
  )
}

function CountBadge({ count }: { count: number }): React.JSX.Element {
  return (
    <span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full bg-muted px-1 font-semibold text-[10px] text-muted-foreground leading-none tabular-nums shadow-xs outline outline-1 -outline-offset-1 outline-border/70">
      {count}
    </span>
  )
}

function Badge({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <span className="rounded border px-1 font-normal text-[10px] text-muted-foreground leading-4">
      {children}
    </span>
  )
}
