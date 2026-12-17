# Device Sync — Spiral-Notepad

## Deploy and configure once
1. Back up your existing website and browser data. Extract the updated ZIP. Copy its contents into the matching existing PUBLIC website repository, preserving your own `.git` folder. Commit and push to the existing GitHub Pages branch. Do not change your website URL or Pages settings.
2. Create ONE separate PRIVATE repository named `website-apps-data` at https://github.com/new. Initialize it with a README. Keep GitHub Pages disabled for this repository. Do not upload any website files into it.
3. Create a fine-grained personal access token at https://github.com/settings/personal-access-tokens/new. Select your account, Only select repositories, `website-apps-data`, and Repository permissions → Contents → Read and write. Metadata read-only is normal. Choose a suitable expiration; keep the generated token in a secure password manager. Never paste it into source code, commit it, or share it.
4. Open your original deployed HTTPS website on the laptop that has your saved content. Open Device Sync, download a local backup, then enter `YOUR-USERNAME/website-apps-data` and the token. Click Connect. Wait for "Synced to GitHub". The app creates `spiral-notepad/data.json` automatically. Repeat with the other website, using the same repository and token.
5. On iPhone Safari open each original deployed website URL, open Device Sync, enter the same repository and token, and click Connect. If it has existing local content different from the shared copy, download a local backup and deliberately choose which version to keep.

## What syncs
All subjects, pages, header and body styles, images, tables, divider settings and deletion markers are included. Existing notebook browser storage limits still apply (often much smaller than 24 MiB). Other open windows may show an updated-elsewhere warning after a pull; reload those windows after saving/backing up any unsaved edits. If the current subject was deleted remotely, use the saved-notepad selector to open another subject. The current notepad tab/page selection is part of the existing saved notebook data.

## Everyday use
- Keep the website open, connected and visible. Automatic checks run every 30 seconds when you are not editing/dragging. Sync Now checks immediately. Offline changes remain in the original browser storage. Reconnect when online. There is no background sync while the site is closed, and this update does not add offline installation or caching.
- The token is held only in the current page's memory. Re-enter the same valid token after refreshing or reopening the site. You do not need to generate a new token each time.
- If two devices changed since the last sync, neither is silently overwritten. Download a local backup before choosing Keep this device or Use GitHub copy. The selected version replaces the other; there is no automatic merge. GitHub SHA checks protect against stale writes. If a different device writes first, try Sync Now again.
- Restore Backup replaces local content after confirmation and pauses automatic sync. Resume when ready. GitHub stores the current snapshot and commit history; deleting content from the app does not erase it from repository history. Keep this repository private and use a narrowly scoped token.
- Each app has a 24 MiB serialized snapshot limit (including encoded images), plus existing browser storage limits. If storage is full, reduce image/GIF size or download backups. GitHub rate limits and free-service limits apply.
- The GitHub Pages website itself is public; your data is private in the separate repository. A browser token is sensitive and should only be entered into your own trusted deployment. Revoke it if it is exposed. No new third-party hosting or app is required.
- Digital Sticky Notes can keep its existing separate `sticky-notes-data` repository and token. No game or simulator is included.

## Verification
JavaScript syntax checks and isolated Chromium sessions with simulated GitHub and browser storage passed two-way transfer, separate data paths and simultaneous-edit conflict resolution. Live GitHub authentication, real IndexedDB/localStorage persistence across browser restarts, and physical iPhone Safari have not been verified. Your deployment and private repository have not been changed by this ZIP.
