# Spiral Notepad — iPhone speed and low-memory opening

## Important: keep your notes safe
- Make a fresh private JSON backup from the laptop (Device Sync → Download Local Backup).
- If the iPhone has unique notes, preserve them before replacing the phone's data.
- Do not clear Safari website data, delete your GitHub repository, or switch to a different website address/domain. Your saved data is tied to the original website origin.

## Deploy the update
1. Extract this ZIP and copy the contents of its Spiral-Notepad folder into your existing public GitHub Pages project, replacing matching files.
2. Keep your existing .git folder and private data repository. Include all files, including phone-safe.html and phone-safe.js.
3. Commit, push, and wait until GitHub Pages finishes deploying.
4. Close old Spiral Notepad tabs on the phone. Open the SAME website URL with `?v=phone-speed-3` appended to the end, so the browser requests the current version without clearing its stored notes.
5. The iPhone should show a notepad, tab, and page chooser. Select the page and tap **Open Page**. The usual editor opens for that one page. Use **Choose Page** in the toolbar to return to the chooser.

## Synchronize from your laptop
Only if the laptop has the correct, complete copy:
1. Laptop: Device Sync → connect to the existing private repo → Upload This Device. Wait for Synced to GitHub or Up to date.
2. Phone: Device Sync → connect to the same repo → Download GitHub Copy. Confirm after saving any unique phone data.
3. Keep the phone in the app, on Wi-Fi, until the download finishes. The phone returns to the page chooser, using the same connection.
4. Verify your notes. On the phone, automatic sync starts disabled after connecting: enable it only after verifying the data, or keep it off and manually sync as needed.

## Emergency access
If the regular editor still has trouble opening, open `phone-safe.html` at the existing website URL (for example, if you visit `https://username.github.io/Spiral-Notepad/`, use `https://username.github.io/Spiral-Notepad/phone-safe.html`). This lightweight, read-only recovery screen lists saved notepads and pages without opening the full editor. It supports text preview and private JSON backup of saved notes. Preview omits pictures; backups retain the original data. It will not replace or delete your notes.

## Speed improvements
- Startup avoids scanning migration data on every visit; abandoned-restore cleanup runs later on phones. PDF and Markdown helper libraries load only when first needed.
- Opening and switching pages retains the one-page-at-a-time mode. Unchanged large sheet bodies are no longer rewritten just to change the selected page, sanitized page fragments are inserted directly, and layout updates are coalesced.
- GitHub downloads reuse already verified local pages and remember their verified hashes. On the first use of this version, eligible older pages are compared one at a time so they may also be reused. Only small new pages can overlap their network waits; large pages remain sequential.
- The streamed backup reader skips long runs of ordinary JSON string characters, reducing work on base64 image data.
- The first complete transfer and the rendering of a very large individual page can still take time, based on the network, browser and page size.

## Changes
- Phone/iPad startup reads small notebook metadata records without reading sheet bodies. Opening a page retrieves that sheet only; switching pages saves the previous state before releasing its HTML and loading the selected page.
- Page headings and link IDs are saved as small metadata alongside page references. For older data without this metadata, the chooser may show generic tab/page names until pages are edited or downloaded through the updated version. The original heading remains present in its sheet.
- Current GitHub snapshots and local JSON backups still use their compatible formats. On mobile, explicit downloads stage verified page bodies one at a time without hashing all existing pages first. On-device sync/backup loads each page body as needed. Restore atomically activates the full validated data set. Desktop keeps its full editor and prior restore behavior.
- Notes, images, drawings, and existing database IDs are preserved. This is not an image compression or deletion operation.
- Older monolithic legacy records and individual very large pages may still exceed mobile browser memory. If even Safe Access cannot open, preserve the laptop backup and report the exact Safari message.

## Verification
JavaScript syntax checks and simulated storage tests passed for both desktop and phone. The phone test verified zero page-body reads when opening the page library, one-at-a-time body access, edits, page reordering, link identity, staged replacement, and rejection of stale writes. Additional simulated tests passed for unchanged body reference reuse, cloud hash reuse/invalidation, downloading only an unmatched page, and streaming image-sized JSON strings. A physical iPhone and live GitHub deployment were not available for testing; actual speed varies.
