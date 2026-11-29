import { type MatchKind, type MatchStatus, PLACED_KINDS } from '@shared/match/status'

/**
 * Pin and legend colors per status (hex: MapLibre paint needs literal colors).
 *
 * Chosen against data.europa.eu's accessible-palette guidance. The four kinds that can appear as
 * pins are compared by hue on the map, so they use different hues *and* different lightness, and
 * stay apart when simulating protanopia, deuteranopia and tritanopia: blue for a track match,
 * dark green for a stay, pink for a hand-placed photo, grey for a photo that brought its own GPS.
 * The old green/teal pair read as the same color at legend size.
 *
 * The colors that never become pins (warnings, exclusions) share two hues on purpose: they are
 * only ever read next to their label, under their group heading. Every color keeps at least 3:1
 * against both the light basemap and the dark sidebar, so a legend dot stays visible in either
 * theme.
 */
export const STATUS_COLORS: Record<MatchKind, string> = {
  matched: '#2563EB', // blue 600
  'matched-stay': '#15803D', // green 700
  manual: '#DB2777', // pink 600
  'has-gps': '#71717A', // zinc 500
  'before-track': '#B45309', // amber 700: needs attention
  'after-track': '#B45309',
  'in-gap': '#B45309',
  'outside-fetched-range': '#B45309',
  'no-capture-time': '#DC2626', // red 600: no position to write
  excluded: '#DC2626',
}

/** Legend counts per status, over `scope` (the selected camera's photo ids) or all photos. */
export function statusCounts(
  statuses: Map<string, MatchStatus>,
  scope: Set<string> | null,
): Map<MatchKind, number> {
  const counts = new Map<MatchKind, number>()
  for (const [id, s] of statuses) {
    if (!scope || scope.has(id)) counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1)
  }
  return counts
}

/** Photos without a position the user should look at, in `scope` or all. */
export function notPlacedIds(
  statuses: Map<string, MatchStatus>,
  scope: Set<string> | null,
): string[] {
  return [...statuses]
    .filter(
      ([id, s]) => (!scope || scope.has(id)) && !PLACED_KINDS.has(s.kind) && s.kind !== 'has-gps',
    )
    .map(([id]) => id)
}
