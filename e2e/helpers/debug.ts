import type { Page } from '@playwright/test'
import type { PreviewSnapshot } from '@shared/preview'

/** Main's newest preview snapshot. Only exposed when the app runs with STECKNADEL_E2E=1. */
export function previewSnapshot(page: Page): Promise<PreviewSnapshot | null> {
  return page.evaluate(() =>
    (
      window as unknown as {
        stecknadelDebug: { previewSnapshot: () => Promise<PreviewSnapshot | null> }
      }
    ).stecknadelDebug.previewSnapshot(),
  )
}
