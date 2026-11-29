import { Button } from '@renderer/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@renderer/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { cn } from '@renderer/lib/utils'
import { type SessionSummary, sessionWrittenPhotos } from '@shared/session'
import { Check, ChevronsUpDown, Images, Route, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'

interface SessionPickerProps {
  sessions: SessionSummary[]
  current: SessionSummary | null
  /** Switches to a session (the caller asks about unsaved work first). */
  onSelect: (id: string) => void
  /** Names the current session so it can be returned to. */
  onSave: () => void
  /** Opens the track picker for the current session. */
  onChangeTrack: () => void
  /** Replaces the photos of this trip: chooses another folder. */
  onChangePhotos: () => void
  /** Forgets this trip; the caller confirms first. */
  onDelete: () => void
}

/** The trips the app remembers: the current one first, everything else by last change. */
export function SessionPicker({
  sessions,
  current,
  onSelect,
  onSave,
  onChangeTrack,
  onChangePhotos,
  onDelete,
}: SessionPickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const choose = (id: string): void => {
    setOpen(false)
    onSelect(id)
  }
  const change = (action: () => void) => () => {
    setOpen(false)
    action()
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          role="combobox"
          aria-expanded={open}
          aria-label="Session"
          data-testid="session-picker"
          className="h-8 max-w-56 justify-between px-2 font-normal"
        >
          <span className="truncate">{current?.name ?? 'Untitled session'}</span>
          <ChevronsUpDown className="size-3.5 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandList>
            <CommandGroup heading="Sessions">
              {sessions.map((session) => (
                <CommandItem
                  key={session.id}
                  value={session.id}
                  keywords={[session.name ?? 'Untitled session']}
                  onSelect={() => choose(session.id)}
                >
                  <Check
                    className={cn(
                      'size-3.5',
                      current?.id === session.id ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{session.name ?? 'Untitled session'}</span>
                    <span className="block truncate text-muted-foreground text-xs">
                      {sessionMeta(session)}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              {/* A named session saves itself; an untitled one only becomes returnable by
                  getting a name. */}
              {current?.name ? null : (
                <CommandItem value="save-session" onSelect={change(onSave)}>
                  <Save className="size-3.5" />
                  <span className="flex-1">Save session…</span>
                </CommandItem>
              )}
              <CommandItem value="change-photos" onSelect={change(onChangePhotos)}>
                <Images className="size-3.5" />
                <span className="flex-1">Change photos…</span>
              </CommandItem>
              <CommandItem value="change-track" onSelect={change(onChangeTrack)}>
                <Route className="size-3.5" />
                <span className="flex-1">Change track…</span>
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandItem value="delete-session" onSelect={change(onDelete)}>
                <Trash2 className="size-3.5 text-destructive" />
                <span className="flex-1">Delete session</span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function sessionMeta(session: SessionSummary): string {
  const parts: string[] = []
  if (session.folderName) parts.push(session.folderName)
  if (session.track) parts.push(`${session.track.count.toLocaleString()} points`)
  const written = sessionWrittenPhotos(session)
  if (written > 0) parts.push(`${written.toLocaleString()} written`)
  return parts.length > 0 ? parts.join(' · ') : 'No photos yet'
}
