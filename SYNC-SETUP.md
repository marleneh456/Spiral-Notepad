# Spiral Notepad — phone restore stability update

## Before updating

1. On your laptop, open Device Sync → Download Local Backup. Keep the JSON backup private.
2. If your phone has notes that are not on the laptop, save those separately before replacing its data. If the phone crashes during backup, do not erase it.
3. Keep the original website URL, both GitHub repositories and your existing GitHub token. Do not clear Safari website data.

## Update the existing website

Extract this ZIP. Copy the contents of the Spiral-Notepad folder over the files in your existing public GitHub Pages project. Keep your existing .git folder. Make sure the new notebook-backup-stream.js and notebook-restore-worker.js files are included. Commit and push, wait for GitHub Pages, and refresh the website on both devices. Close any older Spiral Notepad tabs.

## Recommended: transfer from laptop to iPhone through GitHub

Only proceed if your laptop has the correct and complete copy.

1. Laptop: Device Sync → Connect to your existing private data repository.
2. Laptop: Upload This Device → confirm, and wait for Synced to GitHub (or Up to date).
3. Phone: close other browser tabs, connect to Wi-Fi, open your updated website, and connect to the same private repository.
4. Phone: Device Sync → Download GitHub Copy. Confirm only after preserving unique phone notes. Keep Safari open in the foreground.
5. Wait for download and page-saving progress to finish. The app reopens itself after committing the verified notebook. Open Device Sync to see the completion status and reconnect with your token to resume syncing.
6. Open a few tabs or pages and verify the notebook. Do not upload an older or incomplete phone copy to GitHub.

If you have a laptop JSON backup instead, on the updated phone choose Device Sync → Restore Backup and select the file. The app reads and stages one sheet at a time, validates the complete file, commits it and reloads. Automatic sync is paused until you explicitly choose the correct shared version or successfully sync. Keep the original backup.

## What changed

- The local JSON backup format remains compatible. The reader now scans file slices, validates each sheet, and writes it to IndexedDB in a short transaction. No full-backup JSON.parse or second full in-memory notebook is used during file restore.
- Manual downloads of the current version-3 GitHub format verify and save one sheet at a time, one chunk per request; unchanged local sheets can be reused. Version-1/2 legacy GitHub snapshots remain readable through the previous compatibility path.
- The previous notebook stays active in storage until all incoming pages and metadata have been validated and the final headers are committed atomically. Errors or a changed local revision reject the replacement. Interrupted temporary data can remain until the next cleanup (stages older than 48 hours are removed when opening the app).
- The app reopens after successful staged restore/download to release the old notebook from memory. GitHub credentials remain in memory only, so reconnect afterward.
- The initial IndexedDB re-read and automatic cloud downloads are now sequential. The existing editor still loads saved sheet content into memory; a very large notebook or single image-heavy page can still exceed iPhone Safari memory or browser storage limits. If the phone still closes, send the backup file size and tell us which action crashes: Restore Backup, Download GitHub Copy, or opening a page.
- Updates do not compress, resize, or remove your stored images or text. Staging may temporarily require extra browser storage.

## Verification

All edited JavaScript passed syntax checks. Node tests passed streaming JSON parsing across chunks, escaped characters and Unicode, malformed/wrong-app rejection, and simulated storage staging/abort/commit, unchanged page reuse, and stale revision rejection. A real mobile browser, live GitHub account, storage quotas, and iPhone memory limits could not be tested here. No repositories or live site were modified.
