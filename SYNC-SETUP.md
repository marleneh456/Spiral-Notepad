# Spiral Notepad — faster restore and laptop/phone sync

## Before updating (important)

1. Download a local backup on BOTH devices: Device Sync → Download Local Backup. Keep both JSON backups private. If you have unique unsaved notes, download those pages individually too.
2. Close every old Spiral Notepad tab/window on the laptop and phone. The updated app upgrades its existing IndexedDB database from version 1 to version 2; leaving an old tab open can block that upgrade. Do not clear site data or delete either GitHub repository.
3. Confirm which device contains the most complete version. If both have unique notes, preserve both backups and manually reconcile unique edits before replacing either copy.

## Deploy the update

Extract the ZIP. Copy the **contents** of the Spiral-Notepad folder into the existing public GitHub Pages project, replacing matching files. Keep your existing .git folder. Include the new notebook-restore-worker.js file. Commit and push the update; wait for GitHub Pages deployment to finish. Open the same HTTPS URL on the laptop and phone and refresh both devices. If the old version is still visible, close all tabs for the old site and reopen it without deleting site data.

The updated Device Sync dialog has **Upload This Device** and **Download GitHub Copy** buttons and a progress bar. These are the easiest way to confirm that the update is loaded. The website URL, private data repository, notebook IDs, and valid fine-grained GitHub token are unchanged.

## Get the laptop's correct data onto the phone

Only follow these directions if the laptop contains the complete, correct notebook.

1. On the laptop, open Device Sync and connect to your existing private data repository (username/spiral-notepad-data). If you need to restore a JSON backup first, use Restore Backup and wait for **Restore complete**.
2. Click **Upload This Device**. Confirm only after you have backed up both devices. Wait for **Synced to GitHub** or **Up to date — this device matches GitHub**.
3. On the phone, open the same updated website and connect to the exact same private data repository. Click **Download GitHub Copy**. Confirm only after you have backed up any unique phone notes.
4. Wait for **Synced from GitHub** or **Up to date — this device matches GitHub**. Verify the restored pages.
5. Keep Automatic sync enabled. It checks for changes every 15 seconds while the site is open and connected, and on returning online or to the tab. A focused but idle editor no longer blocks a download indefinitely. Editing, active gestures and text composition still protect your current work. The access token is held in memory only; reconnect after reloading or reopening the website. There is no background service while the app is closed.

If the phone is actually more up to date, reverse the directions instead. Two independently changed versions are not automatically merged. Never click Upload This Device on an outdated device: it replaces the shared version. If unsaved local edits exist, the new explicit download/restore action asks separately before replacing them.

## Changes to storage and restore

- Existing notebook JSON records remain readable. New saves and restored data use individually stored sheet records plus a small notebook metadata record in the same IndexedDB database. Subsequent edits write changed sheets instead of repeatedly serializing and writing the entire notebook. An IndexedDB transaction commits the complete replacement atomically and rejects stale writes from other windows.
- Old version-1 JSON backups are supported. Backup parsing runs in a dedicated web worker on supported browsers, then returns pages one at a time with progress. This avoids a long JSON parse on the main UI thread. A fallback reader is available if the browser cannot start workers.
- Restore does not upload automatically or silently overwrite cloud data. If connected, automatic sync is temporarily paused after restore. Click Upload This Device if that restored copy is authoritative. If automatic sync was previously enabled, it resumes after successful synchronization.
- The opening page is rendered first; other page HTML is sanitized when displayed. A very large individual page or image-heavy notebook can still require time and memory. The initial database upgrade/read and first restore can take longer than ordinary changes.
- Local backup is still the existing JSON format. The backup writer builds it in sheet-sized pieces rather than concatenating a full-notebook string first.
- The version-3 GitHub manifest is unchanged and remains compatible with the earlier incremental sync version. Version-1 and version-2 cloud snapshots remain readable. The updated app downloads raw binary chunks directly when GitHub supports that media type, falls back to the previous API method, validates SHA-256 checksums, and fetches groups of small pages concurrently. A few already downloaded pages can be reused after a temporary interruption while the app remains open. Download is complete only when all pages have been verified and committed locally.
- The prior 96 MiB total serialized notebook cap remains removed for the current cloud format. Browser memory, local storage quota, GitHub limits, the manifest limit, existing per-image and import limits still apply. Older chunks and commits may remain in your private repository.
- Storage Manager → Protect storage requests browser persistence when supported. A browser can decline; regularly keep private backups. Do not clear your browser data.

## Verification and limitations

All edited JavaScript files passed syntax checks. Simulated IndexedDB tests passed legacy JSON loading, sheet-level conversion, changed-sheet-only writes, preservation of existing clipboard data, atomic replacement, rejection of stale concurrent writes, and deletion. Simulated GitHub tests passed a notebook over 105 MiB (highly compressible synthetic content), a stale phone copy followed by explicit download, raw chunk fetch, one-page incremental synchronization, worker-style backup restore, upload of restored data and exact download to the phone, and rejection of a corrupted download without changing local data. These are isolated tests, not actual device or network benchmarks. Physical iPhone Safari, live GitHub authentication/deployment, real IndexedDB performance and browser quota behavior have not been verified in this environment. No live site or private repository was changed.
