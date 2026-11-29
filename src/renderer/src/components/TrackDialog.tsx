import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { ipcErrorMessage } from '@renderer/lib/ipc-error'
import { parseWallInput } from '@renderer/lib/time'
import type { DawarichState } from '@shared/ipc'
import type { FetchRange } from '@shared/track/range'
import type { TrackSummary } from '@shared/track/types'
import { FileUp, Route } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Temporal } from 'temporal-polyfill'

interface TrackDialogProps {
  /** Null until the Dawarich settings have loaded; the GPX option works either way. */
  state: DawarichState | null
  /** The fetched track's range: the default for the next fetch. */
  defaultRange: FetchRange | null
  /** Opens the dialog with this range (the outside-range banner's "Fetch wider range"). */
  openRequest: { range?: FetchRange } | null
  /** Renders only the dialog: another control opens it (the session picker's "Change track"). */
  hidden?: boolean
  onState: (state: DawarichState) => void
  onTrack: (track: TrackSummary) => void
}

type Status =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'tested'; version: string | null }
  | { kind: 'fetching'; page: number; totalPages: number }
  | { kind: 'error'; message: string }

/** `2026-11-02T00:00:00Z` ↔ the typed value `2026-11-02 00:00`, both UTC. */
const toInput = (iso: string): string => iso.slice(0, 16).replace('T', ' ')
const fromInput = (value: string): string =>
  `${(parseWallInput(value) as Temporal.PlainDateTime).toString({ smallestUnit: 'second' })}Z`

function lastWeek(): FetchRange {
  const end = new Date()
  end.setUTCHours(24, 0, 0, 0)
  const start = new Date(end.getTime() - 8 * 86_400_000)
  return { start: start.toISOString(), end: end.toISOString() }
}

/** Picks the trip's track: a GPX file, or a range fetched from Dawarich. */
export function TrackDialog({
  state,
  defaultRange,
  openRequest,
  hidden = false,
  onState,
  onTrack,
}: TrackDialogProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(state?.url ?? '')
  const [key, setKey] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [gpxError, setGpxError] = useState<string | null>(null)
  const [loadingGpx, setLoadingGpx] = useState(false)
  const ids = useId()

  useEffect(
    () =>
      window.stecknadel.on('trackProgress', (p) =>
        setStatus((s) => (s.kind === 'fetching' ? { kind: 'fetching', ...p } : s)),
      ),
    [],
  )

  const onOpenChange = (next: boolean, range: FetchRange = defaultRange ?? lastWeek()): void => {
    if (status.kind === 'fetching' || loadingGpx) return
    if (next) {
      setUrl(state?.url ?? '')
      setKey('')
      setStart(toInput(range.start))
      setEnd(toInput(range.end))
      setStatus({ kind: 'idle' })
      setGpxError(null)
    }
    setOpen(next)
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: react to new requests only
  useEffect(() => {
    if (openRequest) onOpenChange(true, openRequest.range ?? defaultRange ?? lastWeek())
  }, [openRequest])

  const typedKey = key.trim() || undefined
  const busy = status.kind === 'testing' || status.kind === 'fetching'
  const canConnect = state !== null && url.trim() !== '' && (typedKey !== undefined || state.hasKey)
  const startAt = parseWallInput(start)
  const endAt = parseWallInput(end)
  const rangeValid =
    startAt !== null && endAt !== null && Temporal.PlainDateTime.compare(startAt, endAt) < 0

  const loadGpx = async (): Promise<void> => {
    setGpxError(null)
    setLoadingGpx(true)
    try {
      const summary = await window.stecknadel.loadGpx()
      if (summary) {
        onTrack(summary)
        setOpen(false)
      }
    } catch (e) {
      setGpxError(`Couldn’t load the GPX file: ${ipcErrorMessage(e)}`)
    } finally {
      setLoadingGpx(false)
    }
  }

  const test = async (): Promise<void> => {
    setStatus({ kind: 'testing' })
    try {
      const { version } = await window.stecknadel.testDawarich({ url: url.trim(), key: typedKey })
      setStatus({ kind: 'tested', version })
    } catch (e) {
      setStatus({ kind: 'error', message: ipcErrorMessage(e) })
    }
  }

  const fetchTrack = async (): Promise<void> => {
    setStatus({ kind: 'fetching', page: 0, totalPages: 0 })
    try {
      onState(await window.stecknadel.saveDawarichSettings({ url: url.trim(), key: typedKey }))
      setKey('')
      const track = await window.stecknadel.fetchDawarich({
        start: fromInput(start),
        end: fromInput(end),
      })
      onTrack(track)
      setStatus({ kind: 'idle' })
      setOpen(false)
    } catch (e) {
      setStatus({ kind: 'error', message: ipcErrorMessage(e) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      {!hidden && (
        <DialogTrigger asChild>
          <Button size="sm">
            <Route />
            Select track
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md" showCloseButton={!busy && !loadingGpx}>
        <DialogHeader>
          <DialogTitle>Select a track</DialogTitle>
          <DialogDescription>Open a GPX file, or fetch the track from Dawarich.</DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid gap-2">
          <Button
            type="button"
            variant="outline"
            className="justify-start"
            onClick={() => void loadGpx()}
            disabled={busy || loadingGpx}
          >
            <FileUp />
            Open a GPX file
          </Button>
          {gpxError && (
            <p role="alert" className="text-destructive text-xs">
              {gpxError}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          <span className="h-px flex-1 bg-border" />
          {state ? 'or fetch from Dawarich' : 'Dawarich is loading…'}
          <span className="h-px flex-1 bg-border" />
        </div>

        {state && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void fetchTrack()
            }}
            className="grid gap-4"
          >
            <div className="grid gap-2">
              <Label htmlFor={`${ids}-url`}>Server address</Label>
              <Input
                id={`${ids}-url`}
                type="url"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                placeholder="https://dawarich.example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={busy}
                required
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor={`${ids}-key`}>API key</Label>
              <Input
                id={`${ids}-key`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={state.hasKey ? 'Saved — type to replace' : ''}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={busy || !state.secureStorage}
                required={!state.hasKey}
              />
              {!state.secureStorage && (
                <p className="text-destructive text-xs">
                  This computer has no secure key storage, so the API key can’t be saved.
                </p>
              )}
            </div>

            <fieldset className="grid grid-cols-2 gap-2" disabled={busy}>
              <legend className="mb-2 font-medium text-sm">Time range (UTC)</legend>
              <Label htmlFor={`${ids}-start`} className="sr-only">
                From (UTC)
              </Label>
              <Input
                id={`${ids}-start`}
                className="tabular-nums"
                placeholder="YYYY-MM-DD HH:MM"
                value={start}
                aria-invalid={start !== '' && parseWallInput(start) === null}
                onChange={(e) => setStart(e.target.value)}
                required
              />
              <Label htmlFor={`${ids}-end`} className="sr-only">
                To (UTC)
              </Label>
              <Input
                id={`${ids}-end`}
                className="tabular-nums"
                placeholder="YYYY-MM-DD HH:MM"
                value={end}
                aria-invalid={end !== '' && parseWallInput(end) === null}
                onChange={(e) => setEnd(e.target.value)}
                required
              />
            </fieldset>

            <p
              data-testid="dawarich-status"
              role={status.kind === 'error' ? 'alert' : 'status'}
              className={
                status.kind === 'error'
                  ? 'min-h-5 text-destructive text-xs'
                  : 'min-h-5 text-muted-foreground text-xs tabular-nums'
              }
            >
              {status.kind === 'testing' && 'Connecting…'}
              {status.kind === 'tested' &&
                `Connected${status.version ? ` · Dawarich ${status.version}` : ''}`}
              {status.kind === 'fetching' &&
                (status.totalPages > 0
                  ? `Fetching page ${status.page} of ${status.totalPages}`
                  : 'Fetching…')}
              {status.kind === 'error' && status.message}
            </p>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => void test()}
                disabled={busy || !canConnect}
              >
                Test connection
              </Button>
              <Button type="submit" disabled={busy || !canConnect || !rangeValid}>
                Fetch track
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
