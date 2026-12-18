# Spiral Notepad — storage and incremental device sync

## Important: protect your existing notes first

1. On your **laptop and phone**, use Device Sync → **Download Local Backup**. Keep both JSON backups private. If a device has an unsaved-storage warning, download its unsaved pages individually as well.
2. Close all old Spiral Notepad tabs/windows on both devices before updating. Do not clear your browser/site data, change the website URL, or delete your private data repository.
3. Identify which device currently has the most complete notes. If both contain unique edits, keep both backups and reconcile those edits before choosing a version. The app will not silently overwrite two independently edited versions.

## Install the update

Extract this ZIP. Copy the **contents** of its Spiral-Notepad folder over your existing website files in the same public GitHub Pages project. Keep your existing .git directory; the ZIP intentionally does not contain Git history. Commit and push the changed files to GitHub. Wait for the site deployment to finish, then reload the **same URL** on the laptop and phone. Confirm both devices now show "Automatic sync (15 seconds)" inside Device Sync.

No new repository, access token, installation or build step is required. The existing IndexedDB database, notebook keys and backup format are unchanged. The original migration from old localStorage records is still supported. A revision marker lets the app skip full database reads when records are unchanged. The app opens the active page first and sanitizes other page HTML only when displayed.

## Connect your devices

1. Open the updated website on the device with the most complete notebook and choose Device Sync. Connect to your existing PRIVATE GitHub data repository (for example, username/spiral-notepad-data) with the same valid fine-grained GitHub token (Contents read/write). GitHub Pages must be disabled for the private data repository; your public website repo is separate.
2. Click **Sync Now** and wait for "Synced to GitHub" or "Up to date". If the two versions differ, choose **Keep this device** only when you are certain this version is the one to publish and you have backed up both devices.
3. Open the updated website on the other device, connect to the same data repository and tap **Sync Now**. If a conflict appears and the laptop is confirmed to have the complete uploaded copy, choose **Use GitHub copy**. Wait for "Synced from GitHub" or "Up to date".
4. Keep **Automatic sync (15 seconds)** enabled. The app checks for remote changes while open, visible and connected, including after returning to the tab or coming back online. If you are actively editing, it waits before replacing visible notes with a remote version; finish editing and tap Sync Now if needed.

For security, the access token is kept in memory rather than stored permanently. Reconnect after a page reload or reopening the website. Sync is not a background service when the app is closed.

## Restore from a backup

- Device Sync → Restore Backup accepts the existing Spiral Notepad JSON backup format. Wait while the file is read, validated and stored in IndexedDB. It commits the restored records atomically; a failed write does not intentionally replace a partial notebook.
- Restore changes this device only, and temporarily pauses automatic synchronization. Click **Sync Now** after restore. If a conflict appears, compare your backups before choosing which version to keep. Automatic sync resumes after a successful check if it was enabled before restore. You can also explicitly re-enable it with the checkbox.
- A backup restores its saved tab/page selection. Ordinary cloud downloads preserve your current selected tab/page where it still exists. Navigation alone does not produce content conflicts.
- If restoring a different set of notepads removes the currently opened notepad, use the saved notepad list to open a restored one.
- Speed varies with browser memory, device performance, notebook size, images and network. Large single-page content will still need to be processed when opened.

## What changed in storage and synchronization

- Removed the former **96 MiB total serialized notebook sync limit**. The new version-3 format keeps a compact root manifest in the existing spiral-notepad/data.json and stores individually compressed page content in immutable, SHA-256-verified chunks of up to 4 MiB under spiral-notepad/chunks/. There is no fixed total-notebook byte cap in the v3 protocol; browser memory/quota, GitHub repository limits, and a 24 MiB manifest limit still apply.
- Sync reuses page hashes already present at the remote and verifies downloaded chunks before replacing local storage. Only changed pages need transfer in the usual case. The first migration/upload or download can still take longer.
- Switching tabs or pages does not count as cloud content editing. Tab labels, ordering, colors, notes, images and formatting are still synchronized. Compression is lossless; images are not resized or re-encoded.
- Old version-1 and version-2 GitHub data and version-1 local JSON backups remain readable. Update both devices before publishing a v3 manifest: the older application cannot read it.
- The app uses atomic local IndexedDB writes and GitHub's file SHA for conflict checks. Simultaneous edits on two devices can still require you to choose a copy. Always keep backups of unique edits; this version does not automatically merge conflicting content.
- Local storage capacity is controlled by each browser. Storage Manager → Protect storage requests browser persistence (not guaranteed). Do not clear site data. The original per-image/import size limits remain.
- Old chunks and Git history remain in your private repository and may accumulate. Do not delete chunks manually. Deleting an item from the notebook does not erase its Git history.
- Other applications on the same GitHub Pages origin and their data are unchanged.

## Verification

All three modified JavaScript files passed Node syntax checks. A simulated GitHub repository and notebook adapter successfully uploaded and downloaded a notebook with over 105 MiB of serialized page content, detected navigation-only changes without uploading, transferred only one newly edited page, preserved competing edits until an explicit conflict choice, read older version-1 snapshots, restored an existing-format backup, and resumed automatic sync after a successful sync. The test used highly compressible synthetic content. Live GitHub authentication, actual browser IndexedDB persistence, physical iPhone Safari, and network performance were not tested in this environment. Browser limits and GitHub service limits still apply. No live website or private repository was modified.
