/** `2026:11:14 12:05:39` (+ offset) → `2026-11-14 12:05:39 −07:00`. */
export function formatCaptureTime(captureTime: string, offset: string | null): string {
  const [date, time] = captureTime.split(' ')
  const text = `${date.replaceAll(':', '-')} ${time}`
  return offset ? `${text} ${offset.replace('-', '−')}` : text
}

/**
 * `2026-11-02T05:42:49Z` → the shortest date and time in the user's OS format, in UTC:
 * `11/2/26, 5:42 AM` for en-US, `02.11.26, 05:42` for de-DE (the caller says it's UTC).
 */
export function formatUtc(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(iso))
}
