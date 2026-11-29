import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { ipcErrorMessage } from '@renderer/lib/ipc-error'
import { useId, useState } from 'react'

interface SaveSessionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Names the session; resolving closes the dialog and runs the pending action. */
  onSave: (name: string) => Promise<void>
  /** Leaves without naming; the untitled session is discarded. Only used when replacing. */
  onDiscard?: () => void
  /** `replace` asks before a session is swapped out; `name` is the explicit save action. */
  mode?: 'replace' | 'name'
}

/**
 * Asks what to do with an untitled session before it is replaced. A session saves itself, so
 * the only choice is whether this one gets a name.
 */
export function SaveSessionDialog({
  open,
  onOpenChange,
  onSave,
  onDiscard,
  mode = 'replace',
}: SaveSessionDialogProps): React.JSX.Element {
  const ids = useId()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Give the session a name, or choose “Don’t save”.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(trimmed)
    } catch (e) {
      setError(ipcErrorMessage(e))
      setBusy(false)
    }
  }

  const close = (next: boolean): void => {
    if (busy) return
    if (!next) {
      setName('')
      setError(null)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === 'name' ? 'Save session' : 'Save this session?'}</DialogTitle>
          <DialogDescription>
            A session keeps the photos, track and changes of one trip. Naming it lets you come back
            later; its state is saved as you go.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={`${ids}-name`}>Session name</Label>
          <Input
            id={`${ids}-name`}
            value={name}
            autoFocus
            maxLength={100}
            placeholder="Japan 2026"
            aria-invalid={error !== null || undefined}
            onChange={(event) => {
              setName(event.target.value)
              setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save()
            }}
          />
          {error && <p className="text-destructive text-xs">{error}</p>}
        </div>
        <DialogFooter className="pt-2">
          <Button
            variant="ghost"
            size="sm"
            className="sm:mr-auto"
            disabled={busy}
            onClick={() => close(false)}
          >
            Cancel
          </Button>
          {mode === 'replace' && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setName('')
                setError(null)
                onDiscard?.()
              }}
            >
              Don’t save
            </Button>
          )}
          <Button size="sm" disabled={busy} onClick={() => void save()}>
            Save session
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
