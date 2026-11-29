import { Button } from '@renderer/components/ui/button'
import { Command, CommandGroup, CommandItem, CommandList } from '@renderer/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import type { SessionSummary } from '@shared/session'
import { Route } from 'lucide-react'
import { useState } from 'react'
import { sessionMeta } from './SessionPicker'

interface OpenSessionButtonProps {
  /** Named sessions, newest change first. */
  sessions: SessionSummary[]
  onOpen: (id: string) => void
}

/** The way back into a saved trip from the empty onboarding screen. */
export function OpenSessionButton({ sessions, onOpen }: OpenSessionButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const choose = (id: string): void => {
    setOpen(false)
    onOpen(id)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" data-testid="open-session">
          <Route />
          Open session
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-0">
        <Command>
          <CommandList>
            <CommandGroup heading="Saved sessions">
              {sessions.map((session) => (
                <CommandItem
                  key={session.id}
                  value={session.id}
                  keywords={[session.name ?? 'Untitled session']}
                  onSelect={() => choose(session.id)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{session.name ?? 'Untitled session'}</span>
                    <span className="block truncate text-muted-foreground text-xs">
                      {sessionMeta(session)}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
