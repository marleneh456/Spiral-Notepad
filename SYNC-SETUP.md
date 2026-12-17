# Spiral Notepad — expanded storage and Device Sync

## Upgrade your existing website safely
1. **Before refreshing or closing your current notebook:** if a storage warning is visible, download that page as Markdown using Download page (.md). Unsaved content in an open page is not in browser storage and cannot be migrated automatically. Also download a Device Sync local backup if possible; save any unsaved pages separately. Keep the backup private.
2. Close other old Spiral Notepad tabs/windows on each device after protecting unsaved work. Extract this ZIP. Copy the contents of `Spiral-Notepad/` into your existing public Spiral Notepad website repository. Keep your own `.git` folder. Commit and push to the same GitHub Pages branch. Do not change the deployed URL, which is how your browser recognizes the existing storage origin.
3. On the laptop, open the updated deployed website and wait until the status says Saved on this device. The app copies saved notebook subjects, pages, styles, images and deletion markers into IndexedDB in a transaction. Matching legacy keys are removed only after the committed values have been read back. The app never clears unrelated localStorage data. Check your subjects and pages, then open Storage Manager to see that IndexedDB is active. If storage is unavailable, do not discard old data or overwrite your GitHub copy; download pages and investigate the warning.
4. Open the updated deployed website on your iPhone too. The migration runs separately on each device. Confirm both devices have the new version before syncing. Do not continue editing with the old version, which does not understand the new database or the new large-snapshot format. If a failed image insertion was not saved, you may need to reinsert it or import your downloaded Markdown page.
5. Reconnect Device Sync using your existing `username/website-apps-data` private repository and your existing valid fine-grained token. No new token or repository is necessary. If prompted to choose a version, back up first and select the copy that contains the correct complete notebooks. Sync the laptop first if it contains the complete collection.

## Storage Manager
Under Notebook tools → Synchronization → Storage Manager:
- Notebook data reports the serialized saved notebook content size and number of subjects, not an exact measurement of physical database overhead.
- Browser storage estimate reports usage and quota for the entire website origin. The origin can be shared by other apps hosted under the same GitHub Pages username. It is an estimate, not guaranteed free space.
- Request persistent storage asks the browser to protect this origin from automatic eviction; the browser may decline or not support it. Clearing website data can still erase content. Backups remain necessary.
- Backup and restore opens the Device Sync panel. Backup is available without a token.

## New limits
- Local notebook storage: IndexedDB, with browser/device-dependent quota; no fixed 5 MiB localStorage notebook cap. Large collections still need available storage and memory.
- Images: up to 12 MiB per image, with original bytes retained unless you explicitly choose compression. GIFs retain their animation.
- Markdown import: up to 64 MiB per file.
- Device Sync: 128 MiB of serialized snapshot data, including base64 image overhead (not 128 MiB of raw image files).
- JSON backup/restore: 256 MiB serialized data, subject to available memory and storage.

## Synchronization format
The app continues to use `spiral-notepad/data.json` in the existing private repository. Old version-1 snapshots and backups can be read. A small snapshot (up to 4 MiB) is written as the original JSON. Larger snapshots are split into content-addressed binary chunks under `spiral-notepad/chunks/`, with a version-2 manifest in `data.json`. Each chunk and the reconstructed snapshot are checked with SHA-256. The manifest is committed last with GitHub's file SHA check, so a failed upload cannot replace the previously valid manifest. Unchanged chunks can be reused. Existing Sticker Book and Digital Sticky Notes repositories and formats are not changed.

GitHub retains commit history and old chunks; repository storage can grow over time. No automatic garbage collection or history deletion is performed. GitHub free-service/API limits still apply. Large transfers can take longer and may be limited by mobile browser memory. If sync exceeds the limit, the locally saved data remains in IndexedDB. Download backups regularly. A large snapshot is not broken into separate editable image files; the chunks contain the existing serialized notebook data.

## Everyday use
- Automatic sync checks every 30 seconds while the website is open, connected, visible and not actively being edited. Local saving does not need internet after the website is loaded. This update does not add offline installation or caching.
- Credentials are held in the page's memory. Re-enter the same valid token after refreshing or reopening the website. Never store a token in your public repository or share it.
- Simultaneous changes require choosing a version rather than automatically merging. Download a backup before choosing. Other open windows are notified of changed notebook content and stale writes are rejected; reload them after preserving unsaved pages.
- Restore Backup replaces local notebook data after confirmation and pauses automatic synchronization. Resume when ready.
- Wait for Saved on this device before closing. If a save fails, keep the page open and download it as Markdown. Browser storage is not a permanent backup.

## Testing scope
JavaScript syntax checks, isolated Chromium editor tests with simulated IndexedDB (migration, 6.75 MB PNG insertion, restored formatting, storage manager, incoming snapshot and stale-write rejection), and simulated GitHub API tests (legacy compatibility, 26 MiB transfer, conflict handling and corrupted chunk rejection) passed. Direct navigation was blocked in the testing browser; native IndexedDB persistence across restarts, live GitHub authentication, and physical iPhone Safari were not verified. This ZIP does not contain your actual browser notebook data or change your live deployment.
