# stecknadel

## 0.2.1

### Patch Changes

- On macOS, Stecknadel keeps its Local Network permission across updates. Before, an update could stop the app from reaching a Dawarich server on your home network without asking again. After this update, macOS may block it once more: open System Settings → Privacy & Security → Local Network, turn Stecknadel off and on again, then quit and reopen Stecknadel. ([`4f0a5da`](https://github.com/LekoArts/stecknadel/commit/4f0a5da328c3d460bb53c1aada0903ea064faddc))

## 0.2.0

### Minor Changes

- Right-click a camera to rename it or copy its serial number. The camera list now shows just the name you gave it, and the menu shows the full serial the photo files carry. ([`37e4b4d`](https://github.com/LekoArts/stecknadel/commit/37e4b4d1379b4d1e5c4e15a2331ea9ac35882fbb))

- Runs on Electron 45 (Chromium 156), which starts faster and reads the app's own files more quickly. Your saved Dawarich API key keeps working; if the system has rotated its keychain key, Stecknadel quietly stores the key again under the new one. ([`3f50197`](https://github.com/LekoArts/stecknadel/commit/3f50197ae36a99d5caa6aeaa5a508c629b149573))

- A new look: panels sit as separate rounded cards with room between them, the main buttons use a deeper blue, and the photo statuses now have colours that stay apart in both light and dark mode. Picking photos or a track is one dialog that offers a GPX file or Dawarich, and the map keeps buildings flat instead of showing 3D blocks. Scrolling panels fade at the edge that still has more to show, photo tiles dip slightly when pressed, and corners of things inside a card follow the card's curve. Dialogs and menus settle faster, and ask for less motion in the system settings and they appear without moving. ([`37e4b4d`](https://github.com/LekoArts/stecknadel/commit/37e4b4d1379b4d1e5c4e15a2331ea9ac35882fbb))

- Sessions: every trip keeps its photo folder, track and working state, so you can switch between trips and come back to a session without redoing your camera times or manual placements. ([`c277df6`](https://github.com/LekoArts/stecknadel/commit/c277df604018510a00102a2434aa4585dbcbb8bc))

### Patch Changes

- Updates the bundled ExifTool and the map renderer to their latest releases. ([`8e42fd6`](https://github.com/LekoArts/stecknadel/commit/8e42fd67b66b2c1af72637bfbf77dc6c218b6dc3))

- On macOS, Stecknadel asks for your login keychain password at most once per launch, and only when it actually needs your saved Dawarich key. Before, it could ask before you had done anything, and several requests at once could each ask again. ([`37e4b4d`](https://github.com/LekoArts/stecknadel/commit/37e4b4d1379b4d1e5c4e15a2331ea9ac35882fbb))

- Stecknadel's interface is now built only from the app's own theme: the corners, surfaces, warning colours, focus rings and small text sizes all come from shared tokens instead of one-off values, so a change in the theme reaches every panel and control. ([`8d3b3cc`](https://github.com/LekoArts/stecknadel/commit/8d3b3ccb912b6b71a2b0a2a939a6820a01cdec5b))

## 0.1.3

### Patch Changes

- On macOS, Stecknadel now asks for local network access the first time it connects to a Dawarich server at home. Before, macOS could mix it up with other Electron apps and block the connection without asking. ([`fbcc73a`](https://github.com/LekoArts/stecknadel/commit/fbcc73a3fa089e993473944c89782bb05d8cf35d))

## 0.1.2

### Patch Changes

- On macOS, a Dawarich server on your local network can be reached again. macOS now asks to allow Stecknadel on the local network, and if access is off, the error says where to turn it on. ([`625e94f`](https://github.com/LekoArts/stecknadel/commit/625e94f7705dfb55e4134c9bd55ee630ab69d745))

## 0.1.1

### Patch Changes

- macOS no longer says the downloaded app "is damaged". The app is now signed ad hoc, so macOS shows its usual warning for apps from unidentified developers, which you can get past in System Settings → Privacy & Security. ([`9383fe9`](https://github.com/LekoArts/stecknadel/commit/9383fe953858ded0a95918b658676035af2fa318))

## 0.1.0

### Minor Changes

- Initial release: geotag photos from Dawarich tracks or GPX files. Load a folder of JPEG, HEIC and RAW photos, check each camera's time zone and clock, see every photo on a map exactly where ExifTool will put it, fix the ones that need it, then write the positions and get a report. Writes can be undone. ([`317d1f6`](https://github.com/LekoArts/stecknadel/commit/317d1f674db8d8f7bd35cb121344f48d11cf6ae4))
