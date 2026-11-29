import { formatUtc } from '@renderer/lib/format'
import type { TrackSummary } from '@shared/track/types'

interface TrackPanelProps {
  track: TrackSummary
}

export function TrackPanel({ track }: TrackPanelProps): React.JSX.Element {
  const skipped = Object.values(track.dropped).reduce((a, b) => a + b, 0)

  return (
    <section aria-label="Track" className="flex flex-col gap-2 p-panel-pad">
      <dl data-testid="track-summary" className="grid gap-0.5">
        <dt className="sr-only">Source</dt>
        <dd className="truncate" title={sourceLabel(track)}>
          {sourceLabel(track)}
        </dd>
        <dt className="sr-only">Points</dt>
        <dd className="text-muted-foreground tabular-nums">
          {track.count.toLocaleString()} points
          {skipped > 0 && ` · ${skipped.toLocaleString()} skipped`}
        </dd>
        {track.first && track.last && (
          <>
            <dt className="sr-only">Time span</dt>
            <dd className="text-muted-foreground text-xs tabular-nums">
              <span className="whitespace-nowrap">{formatUtc(track.first)} –</span>{' '}
              <span className="whitespace-nowrap">{formatUtc(track.last)} UTC</span>
            </dd>
          </>
        )}
      </dl>
    </section>
  )
}

function sourceLabel(track: TrackSummary): string {
  return track.source.kind === 'gpx' ? track.source.fileName : 'Dawarich'
}
