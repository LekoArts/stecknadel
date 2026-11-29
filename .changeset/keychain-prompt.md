---
'stecknadel': patch
---

On macOS, Stecknadel asks for your login keychain password at most once per launch, and only when it actually needs your saved Dawarich key. Before, it could ask before you had done anything, and several requests at once could each ask again.
