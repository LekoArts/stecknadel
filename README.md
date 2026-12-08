# Stecknadel

Stecknadel puts the right GPS position into your travel photos. It takes the location history your phone recorded during a trip and works out where each photo was taken. Stecknadel is German for a pin.

It works in four steps:

1. Open a folder of photos.
2. Load the track of the trip: a GPX file, or your history from a Dawarich server.
3. Check that each camera's clock is set to the right time zone. Stecknadel suggests the zones from the track.
4. Look at the map, fix the photos that need it, then click **Write**.

Every position comes from ExifTool, the standard tool for photo metadata. The map shows exactly what ExifTool will write, before anything is written.

https://github.com/user-attachments/assets/1023cd71-accd-4c5e-b0a1-1df18a8e839e

## Contents

- [What you need](#what-you-need)
- [Install](#install)
- [Your first trip](#your-first-trip)
- [What each status means](#what-each-status-means)
- [Set a camera's clock](#set-a-cameras-clock)
- [Fix a photo in the wrong place](#fix-a-photo-in-the-wrong-place)
- [Choose which photos to write](#choose-which-photos-to-write)
- [Write the positions](#write-the-positions)
- [Undo a write](#undo-a-write)
- [The track](#the-track)
- [Find and select photos](#find-and-select-photos)
- [Panels and keyboard](#panels-and-keyboard)
- [Settings](#settings)
- [New versions](#new-versions)
- [Your privacy](#your-privacy)
- [If something looks wrong](#if-something-looks-wrong)
- [Known limits](#known-limits)
- [Development](#development)
- [License](#license)

## What you need

- **Your photos.** JPEG, HEIC, HEIF, CR3, NEF, NRW, ARW, SR2, RAF and DNG files.
- **A track that covers the trip.** A GPX file from your phone or another app, or a [Dawarich](https://dawarich.app) server. Dawarich is a self-hosted app that records where you have been.
- **For Dawarich, an API key.** Open your account settings in Dawarich. The key is shown there.

## Install

Download the latest version from the [Releases page](https://github.com/LekoArts/stecknadel/releases).

| Your system           | File                                | Notes                                                                |
| --------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Windows               | `Stecknadel-<version>-setup.exe`    | Installs for your user and updates itself.                           |
| Windows, no install   | `Stecknadel-<version>-portable.exe` | Runs from any folder. Tells you when a new version exists.           |
| macOS (Apple silicon) | `Stecknadel-<version>.dmg`          | Drag the app into Applications. Tells you when a new version exists. |

The builds are not signed with an Apple or Microsoft certificate, so your system warns you the first time. This is expected.

- **Windows:** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS:** macOS says it can't check Stecknadel for malware. Click **Done**. Open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Stecknadel. You do this once.

## Your first trip

1. Open Stecknadel and click **Open folder**. Choose the folder that holds the trip's photos. Stecknadel also reads its subfolders.
2. In the **Track** box at the bottom left, click **Open GPX file**. Or click **Fetch from Dawarich** and enter your server address, your API key and the trip's dates.
3. Look at the cameras in the left sidebar. After the folder and the track are loaded, each camera shows the time zone Stecknadel worked out for it, for example "Los Angeles + 1 change". Click a camera to check it. See [Set a camera's clock](#set-a-cameras-clock).
4. The map fills with a pin for each photo Stecknadel could place. Each photo also gets a coloured dot for its status. The legend at the bottom left of the map counts the photos.
5. Click a photo to see its pin, and its metadata on the right.
6. Fix the photos that need it. See [Fix a photo in the wrong place](#fix-a-photo-in-the-wrong-place).
7. Click **Write** at the top right of the map.

## What each status means

Each photo has one status. It shows as a coloured dot in the grid, in the list and in the map legend.

| Status                    | What it means                                                                                                 | Does Stecknadel write it? |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Matched                   | The photo's time falls between two nearby track points.                                                       | Yes                       |
| Placed at stay location   | The photo was taken during a long stop, such as a night in a hotel. It gets the position of that stop.        | Yes                       |
| Placed by hand            | You picked the position on the map.                                                                           | Yes                       |
| Already has GPS           | The file already has a position. Stecknadel keeps it, unless you turn on replacing it in Settings.            | No                        |
| Before the track          | The photo was taken before the first track point.                                                             | No                        |
| After the track           | The photo was taken after the last track point.                                                               | No                        |
| In a track gap            | The track has no points around this time, for example during a flight.                                        | No                        |
| Outside the fetched range | You fetched only part of the trip from Dawarich.                                                              | No                        |
| No capture time           | The file has no date and time.                                                                                | No                        |
| Excluded                  | Stecknadel will not touch this file. For example, it cannot be read, or two RAW files share one sidecar name. | No                        |

A photo that is not written can still be placed by hand, unless it is excluded.

## Set a camera's clock

Click a camera in the left sidebar. Its time settings appear under **Camera time**.

**Why this matters.** A photo only says when it was taken on the camera's clock, in local time. Stecknadel needs the time zone the clock was set to. With the wrong zone, every photo from that camera lands in the wrong place.

- **Detected from the track.** Stecknadel reads the zone from the track's position, assuming the clock showed local time. If it says "Guessed from this computer", load a track or pick the zone yourself, then click **Keep**.
- **Clock set to.** Pick another zone from the list, or a fixed UTC offset such as UTC+02:00. Fixed offsets keep the same time all year, without daylight saving.
- **Zone changes.** If you changed the clock during the trip, click **Add zone change**. Enter the camera time of the first photo taken in the new zone, then pick the new zone.
- **Fast or slow.** Camera clocks drift. Enter how many seconds the clock was ahead or behind, and choose **Fast** or **Slow**.
- **Use the time zone saved in each photo.** Some cameras store the offset in every photo. Stecknadel then uses it. If it disagrees with the zone you picked, the photo shows a warning.
- **Copy zone from…** If two cameras were set the same way, copy one camera's zones and zone changes to the other. Each camera keeps its own clock drift.

Camera time settings last until you close the app. Camera names are kept: right-click a camera to rename it, or to copy its serial number.

## Fix a photo in the wrong place

Select one photo. Its actions appear over the map.

### Find the clock offset

Use this when a photo lands near the right place but not on it. Usually the camera's zone or clock was off, so all photos from that camera are off in the same way.

1. Click **Find offset**.
2. Click the map where the photo was really taken.
3. Stecknadel lists the clock settings that would put the photo there, with the time zone, the clock drift and the distance.
4. Click **Apply** on the right one. All photos from that camera move.

### Place a photo by hand

Use this when no clock setting can help, for example for a photo taken from a plane.

1. Click **Place on map**.
2. Click where the photo was taken.

To undo it, click **Remove placement**.

### Copy another photo's position

1. Select the photo that needs a position, and click **Copy location**.
2. Click the pin of a photo that is in the right place. The selected photo gets its position.

## Choose which photos to write

**Write** writes only one set of photos at a time. The button shows how many photos it will write, for example "Write (4)".

Select photos first to narrow it down:

- Click a photo to select it.
- Hold Cmd (macOS) or Ctrl (Windows) and click to add or remove photos.
- Hold Shift and click to select a range.
- Press Cmd+A or Ctrl+A to select the photos you can see. Press Escape to clear the selection.
- Right-click a photo for **Write this photo**, or **Write selected photos** when several are selected.

The confirmation shows the sets you can write, with the number of photos in each:

| Set               | What it writes                                       |
| ----------------- | ---------------------------------------------------- |
| Selected photo(s) | Only the photos you selected.                        |
| Photos in view    | The photos left after the camera and status filters. |
| All from _camera_ | Every photo from the camera of the selected photo.   |
| All photos        | Every photo with a position, from every camera.      |

The dialog starts with the first set. Click another one to switch. Photos outside the set stay as they are.

## Write the positions

1. Click **Write** at the top right of the map.
2. Check the count per status and the writing options. The options come from Settings. Click **Write**.
3. Don't move or edit the photos while it writes.
4. The report lists every photo with its result: written, failed, not placed or skipped. Use the filters to see one group, or click **Export report as CSV** to save the list.

What Stecknadel writes:

- The latitude and longitude, and the altitude when the track has it.
- For JPEG and HEIC files, into the file itself.
- For RAW files, into the RAW file or into an `.xmp` sidecar next to it. You choose this in Settings.
- The photo's time zone offset, so other apps show the right local time. Stecknadel never replaces an offset a photo already has. You can turn this off in Settings.

Before it writes, Stecknadel checks that each file has not changed since you loaded it. After it writes, it reads every file back and compares the position with the map. A photo that does not match is reported as failed.

If the camera settings or the track changed while the map was still catching up, Stecknadel stops and asks you to check the map again.

## Undo a write

Click the history button next to **Write** to open **Recent writes**.

| Action                | What it does                                                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Restore values**    | Puts back the GPS and time zone values the files had before the write, and removes sidecar files the write created.                                                                                                        |
| **Restore originals** | Replaces the edited files with their `<file>_original` copies. ExifTool keeps only the oldest copy, so an older copy from another tool comes back instead. Only offered when **Keep a copy of each original file** was on. |
| **Delete copies**     | Deletes those copies to free space.                                                                                                                                                                                        |
| **Forget**            | Removes the write from the list. Use it when the files were moved or deleted.                                                                                                                                              |

A file you edited in another app after the write is left alone.

If Stecknadel stopped in the middle of a write, for example because the computer shut down, the write says "Stopped before it finished". Stecknadel cannot tell which of those files you edited since, so it asks first. If you confirm, it puts back the old values in every file of that write, including ones you changed afterwards, and removes the sidecar files the write created.

## The track

- **GPX file.** Click **Open GPX file**. Stecknadel reads track points and waypoints, and tells you about points it had to skip.
- **Dawarich.** Click **Fetch from Dawarich**. Enter the server address, your API key, and the start and end of the trip in UTC. Click **Test connection** to check both before fetching. Your key is stored encrypted and is not shown again. If your server runs on your home network, macOS asks whether Stecknadel may find devices on your local network: click **Allow**. You can change this later in **System Settings → Privacy & Security → Local Network**. If Stecknadel stops reaching your server after an update, turn it off and on again there, then quit and reopen Stecknadel.
- **Fetch a wider range.** If photos were taken outside the fetched dates, a bar above the photos says so. Click **Fetch wider range**. The dates are already filled in.

**Long stops.** When the track stays in one place for a long time, such as a night in a hotel, the phone often records no points. Stecknadel treats the stop as one place, so photos taken there get its position.

**Flights.** When the track jumps far between two points, Stecknadel does not guess. Photos taken in between show "In a track gap". Place them by hand.

## Find and select photos

**Cameras.** The left sidebar lists every camera with its photo count. Click a camera to show only its photos. Click **All cameras** to show all.

**Grid and list.** The toolbar above the photos switches between a grid and a list. The slider at its right end sets the thumbnail size in the grid. In the list, drag the line between two column headings to change a column's width, or double-click it to reset the width.

**Sort.** In the list, click a column heading to sort by it. Click it again to reverse the order.

**Status filters.** **Needs attention** shows the photos without a position and the photos with a time warning. **Placed** shows the photos that will be written. **Already has GPS** shows the photos that keep their position.

**Metadata.** The right panel shows every tag ExifTool reads from the selected photo. Type in the filter box to find a tag.

Click an empty spot in the photo area, or press Escape, to clear the selection.

## Panels and keyboard

Drag the line between two panels to resize them. Drag a panel past its smallest size to close it. When you open it again, it has its earlier size.

| Action                        | Mac         | Windows      |
| ----------------------------- | ----------- | ------------ |
| Show or hide the cameras      | Cmd+1       | Ctrl+1       |
| Show or hide the photos       | Cmd+2       | Ctrl+2       |
| Show or hide the metadata     | Cmd+3       | Ctrl+3       |
| Show only the map, or go back | Cmd+0       | Ctrl+0       |
| Reset the window zoom         | Cmd+Shift+0 | Ctrl+Shift+0 |
| Open Settings                 | Cmd+,       | Ctrl+,       |

The same actions are in the **View** menu and in the buttons at the top right of the map. Stecknadel remembers your panels for the next start.

## Settings

Open Settings from the Stecknadel menu on macOS, or from the gear at the top of the left sidebar on Windows.

| Setting                                                       | What it does                                                                                      | Default     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------- |
| Interpolate between points up to                              | The longest time between two track points that a photo may be placed between.                     | 30 minutes  |
| Use the nearest point up to                                   | The longest time between a photo and the nearest track point, when it is not between two.         | 30 minutes  |
| Bridge gaps where the track starts and ends at the same place | Whether long stops are filled in. See [The track](#the-track).                                    | On          |
| Within                                                        | How close the points before and after a stop must be.                                             | 250 m       |
| Gaps up to                                                    | The longest stop that is filled in.                                                               | 24 hours    |
| Replace GPS positions photos already have                     | Also write photos that came with a position.                                                      | Off         |
| Write the time zone offset (OffsetTimeOriginal)               | Save the time zone offset into each written photo.                                                | On          |
| Keep a copy of each original file                             | Keep `<file>_original` next to each edited file, so you can restore it.                           | Off         |
| For RAW files, write into                                     | The RAW file itself, or an `.xmp` sidecar next to it.                                             | RAW file    |
| Map                                                           | OpenFreeMap (needs internet), your own map style address, or a local map file that works offline. | OpenFreeMap |

## New versions

Stecknadel checks GitHub for a new version when it starts, and every six hours.

- **Windows installer:** the update downloads in the background. A notice offers **Restart to install**.
- **Windows portable and macOS:** a notice links to the new version on the Releases page.

## Your privacy

- Your photos and your track stay on your computer. Stecknadel uploads nothing.
- Stecknadel only connects to the Dawarich server you enter, the map server you choose, and GitHub, to check for updates.
- Your API key is encrypted by your system and is never shown in the window. Stecknadel only unlocks it when it talks to Dawarich, so macOS may ask for your login password the first time you connect in each session.
- Stecknadel only accepts a plain `http://` Dawarich address for a server on your computer or your local network.

## If something looks wrong

| What you see                                       | What to try                                                                                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| No pins on the map                                 | Load a track.                                                                                                                                   |
| All photos from one camera are in the wrong area   | That camera's time zone is wrong. Pick the right one, or use **Find offset** on one photo.                                                      |
| A camera's photos are a little off along the route | The clock was fast or slow. Use **Find offset**.                                                                                                |
| A photo is "In a track gap"                        | The phone recorded nothing then. Use **Place on map**.                                                                                          |
| A photo is "Outside the fetched range"             | Click **Fetch wider range**.                                                                                                                    |
| The **Write** button is greyed out                 | Hover it. It says why, for example "No photo in view has a position to write".                                                                  |
| The report shows a failed photo                    | Read its message. Common causes: the file is read-only, or it changed after you loaded it.                                                      |
| A HEIC photo has no thumbnail                      | The pin, status and metadata still work.                                                                                                        |
| macOS asks for your login password every time      | The app is not signed with an Apple certificate, so the keychain forgets your “Always Allow”. Allow it, or load a GPX file instead of Dawarich. |

## Known limits

- Builds are only made for Windows (x64) and macOS (Apple silicon).
- The builds are not signed. See [Install](#install).
- Camera time settings are not kept after you close the app.
- Some HEIC files show no thumbnail.

## Development

Stecknadel is an Electron app. The window uses React, TypeScript, Tailwind and shadcn/ui. The map uses MapLibre. All photo work goes through ExifTool, via exiftool-vendored.

You need Node.js 22 or newer, pnpm 11, and macOS or Windows.

```sh
pnpm install
pnpm fixtures   # download the pinned test photos
pnpm dev        # start the app with live reload
```

| Command              | What it does                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`          | Check formatting and lint rules.                                                                                             |
| `pnpm typecheck`     | Check the TypeScript types.                                                                                                  |
| `pnpm test`          | Run the unit tests.                                                                                                          |
| `pnpm test:native`   | Run the tests that call the real ExifTool.                                                                                   |
| `pnpm test:e2e`      | Run the end-to-end tests against the packaged app. Build it first: `pnpm build && pnpm package:mac:dir`.                     |
| `pnpm make-fixtures` | Generate the test JPEGs.                                                                                                     |
| `pnpm make-demo`     | Create a made-up trip from San Francisco to Seoul, with a GPX track and photos for every case. It prints the folder to open. |
| `pnpm package:mac`   | Build the macOS disk image. Run `pnpm build` first.                                                                          |
| `pnpm package:win`   | Build the Windows installer and portable app. Run `pnpm build` first, on Windows.                                            |

## License

[MIT](LICENSE)
