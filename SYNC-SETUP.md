# Spiral Notepad — IndexedDB storage upgrade and Device Sync

## Before updating (important)

1. If a page currently shows the storage-full warning, use **Download page (.md)** before refreshing or closing it. An image that failed to save is not present in the old stored notebook. The upgrade cannot recover data that was never saved.
2. Back up saved notebooks using Device Sync → Download Local Backup, if available. If that fails, download your important pages individually. Keep backups private.
3. Close all other old-version Spiral Notepad tabs and windows on both devices before updating. Do not clear browser/site data, change your Pages URL, or delete your private repository.

## Deploy the update

Extract the ZIP and replace the website files in your existing PUBLIC Spiral Notepad repository (including the new `notebook-storage.js`). Keep your existing `.git` folder. Commit and push to the same GitHub Pages source branch and directory as before. No build step, server, subscription, package install or new GitHub repository is needed. Wait for GitHub Pages deployment to finish and open the same HTTPS website URL. Refresh each device so the new version loads. The asset URLs include a new version parameter to reduce stale-cache problems.

On first load, the app copies existing Spiral Notepad localStorage records into its own IndexedDB database in one transaction. Only after a successful copy are the corresponding old records removed from localStorage. Other applications' storage is not changed. The migration marker prevents a later import of stale old records. Check your saved subjects, pages and formatting before reconnecting. If a page was downloaded because of a prior storage error, use Upload page (.md) to recover it as appropriate.

## Storage Manager

Open Notebook tools → Storage Manager. It displays the amount of serialized notebook data and the browser's estimate of origin-wide usage and quota (other apps on the same GitHub Pages origin may be included). Protect storage requests browser persistence if supported; browsers may decline. Download all notepads creates a private JSON backup. Retry local save attempts to save the current page again if an error occurred. Wait for the “Saved on this device” status before closing. Safari may not always show a warning when a tab is closed.

IndexedDB allows much more local storage than localStorage, but quotas vary by browser, device, free disk space and browsing mode. The app allows individual images up to 10 MiB and Markdown imports up to 64 MiB. GIF and image data remain embedded in the existing document format without automatic quality loss. Very large notebooks may take longer to load or sync, especially on phones. Clearing browser data can delete IndexedDB data; maintain backups.

## Existing Device Sync configuration

Use your existing private repository `YOUR-USERNAME/website-apps-data` with GitHub Pages disabled, and your existing valid fine-grained access token authorized for Contents read/write. You do not need another token or repository. The site asks for the token again after reopening; it is held in memory only. Never put it in the public source code. If you are configuring for the first time, initialize the private repository with a README and use a token restricted to that repository.

1. Connect the laptop first; make sure its latest notes are present and saved locally. Use Device Sync → Sync Now.
2. Update and open the new version on your iPhone, then connect to the same private repository. If a conflict is shown, back up both devices before choosing the version to keep. Verify the synced notebooks before discarding backups.
3. Sync runs every 30 seconds while the site is visible, connected, and not editing. Offline edits are saved locally; reopening the site itself offline still depends on browser caching. There is no background sync when the app is closed.

## Larger synchronization snapshots

- Spiral Notepad continues to use `spiral-notepad/data.json`. Old version-1 snapshots are supported. Up to 24 MiB, the existing single-file format remains in use. Larger snapshots use a version-2 manifest and immutable, SHA-256-verified 4 MiB chunks under `spiral-notepad/chunks/`. The manifest is published only after all chunks are present and local content is rechecked. GitHub file SHA checks protect against concurrent changes. A missing or corrupt chunk aborts download without replacing local data.
- The new synchronization limit is 96 MiB of serialized snapshot data, including base64 image overhead. Local IndexedDB storage and JSON backup are not capped by this sync limit. Actual browser memory and GitHub service limits still apply. Large syncs may take multiple requests and time; do not close the tab until they finish.
- Update BOTH devices before using chunked sync. Older code cannot read the new version-2 manifest. Sticker Book and Digital Sticky Notes are unchanged and retain their own formats.
- The private repository retains old chunks and commit history. Deleting data locally does not erase its Git history. Storage and API rate limits still apply, and old chunks may accumulate over time. Do not manually delete chunk files referenced by a current manifest.
- Conflicting versions require a choice, not automatic merging. A successful pull atomically updates local IndexedDB records; another window may need to reload. Unsaved current content can be included in a local backup, but must be saved or resolved before it can be synced.

## Verification and limitations

JavaScript syntax checks and isolated Chromium tests using simulated IndexedDB, localStorage and GitHub API responses passed legacy-data migration, rich formatting, more than 6 MiB of saved content, Storage Manager, roughly 28 MiB chunked upload/download, conflict handling and JavaScript runtime checks. Browser navigation to test origins was blocked by the test environment; real IndexedDB persistence, live GitHub authentication/deployment and physical iPhone Safari have not been verified. No guarantee of zero future storage or network errors is possible. The live GitHub site and private repository have not been changed by this ZIP.
