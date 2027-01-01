UPDATE: TOUCH-SCREEN DRAG AND RESIZE FIX
Floating toolbox movement now supports native touch and pointer events, recovers from interrupted gestures, responds immediately when leaving screen edges, and has a larger phone resize handle. See FLOATING-TOOLS.md.

FLOATING TOOLBOX SECTIONS UPDATE
See FLOATING-TOOLS.md for individual draggable and resizable panels.

IPHONE LOADING SPEED UPDATE
See SYNC-SETUP.md for deployment and memory-safe loading instructions.

IPHONE LOW-MEMORY OPENING UPDATE
See SYNC-SETUP.md for deployment, page chooser, and safe access instructions.

PHONE RESTORE STABILITY UPDATE
See SYNC-SETUP.md for important backup, deployment and phone restore instructions.

STRAIGHT NAVY TEXT CURSOR
========================
The notebook body and title use a straight navy-blue blinking caret.
On ruled notebook text, its bottom meets the exact lower edge of the rule.
This is a visual cursor only; typing, selecting text and inserting images
still use the browser’s actual editable caret. There is no settings section.
When an exact position cannot be measured or during composition, the real
native navy caret remains visible. The custom cursor does not print or save
with the notes.

KEEP THE CURSOR ON RULED LINES
==============================
Image and table flow spacing follows the actual rendered block height.
When a picture is resized, moved, deleted or reloaded, unused image
padding is cleared so following editable lines return to the paper grid.
The text cursor after an inserted picture lands in an actual editable line.

DELETE SELECTED ITEMS
=====================
Select an image, drawing, annotation or table item, then press Backspace
or Delete. Selected pictures and drawings are removed without deleting
the nearby text. With a filled cell selection the shortcut clears the
selected cells; the Delete cell button removes the cells themselves.
With no item selected, writing and normal text deletion behave as usual.

SELECT ALL AND ALIGN
====================
Click inside the notebook notes, press Ctrl+A (Command+A on Mac),
then choose Center, Left or Right under Text alignment. The entire
current page remains selected, including pictures, paragraphs, list
items, blank lines and table cells. Inline pictures stay with their
text; standalone images align separately. Centering a wrapped picture
moves it onto its own line. Other pages and header artwork are unchanged.
For partial selections, the existing selected-text formatting still works.

INSERT IMAGES AT THE CURSOR
===========================
Click or tap where the blinking cursor should be, including a blank ruled
line. Then choose Add image, Paste image, or paste with Ctrl+V/Command+V.
A temporary invisible insertion anchor is placed at the actual cursor before the picker opens. It is removed when the image is inserted or the dialog is canceled.
Choose Left, Center or Right to place an image on its own line, or Next to
text — Left or Right to place it immediately beside the selected text.
There is no separate line-number field. If the original cursor location
was changed while the picker was open, cancel and select it again.
Ordinary image resizing pushes subsequent text down. Explicit front and
behind layers still overlap text by design. Header media remains separate.

IMAGE ALIGNMENT AND TEXT REFLOW
================================
Choose Add image, select Left, Center or Right under Image alignment,
and Insert image. No text selection is required. The image uses its own
line by default and growing it pushes the following text down.
Alternatively, choose Next to text — Left or Right; the image is inserted
at that selection endpoint (or caret) and surrounding text reflows.
Image position and text flow still offers optional In front of text or
Behind text for deliberate overlapping without moving text.
Existing ordinary foreground overlays from earlier versions switch to
flow layout when resized, unless explicitly kept in an overlay mode.
Free-positioned pictures, drawings, and behind-text overlays retain their
previous positioning, and header media keeps its existing layout.
Moving an in-flow image freely on the paper converts it to an overlay.

IMAGE ALIGNMENT AND NEXT TO TEXT
--------------------------------
In Add image or Size & layout, use Image alignment (Left, Center, Right)
to position the image against the writing area. Alternatively, select a
line or words and use Position next to selected text (Left or Right).
Switch between the two groups by selecting a different button. The active
choice is highlighted; the selected size and front/behind layer are kept.
Existing overlay images can be realigned without moving text or tables.
The original text anchor is remembered when changing to page alignment.

ROTATE IMAGES AND DRAWINGS
-------------------------
Select an image or drawing on the notebook or from the item dropdown.
Use 90-degree left/right rotation, enter a custom absolute angle, or
reset to 0. Header artwork has the same controls. The original image
file is kept unchanged and the rotation is saved/synced as metadata.
In the drawing editor, choose Move and select a stroke, shape or area.
Rotate it left or right 90 degrees, or enter a custom relative angle
and press Rotate. Undo and Redo work for those canvas edits.

PHONE NOTEBOOK SCALE
--------------------
On screens up to 600 CSS pixels wide, the notebook displays saved text
sizes (including the title, tables and individually sized words) at
75%, and images/drawings at 75% of their normal responsive width.
Laptop dimensions, saved font sizes and image widths are unchanged,
including when synced between devices. The paper line grid is unchanged.
Header and note horizontal scrollbars are above the notebook, outside
the paper, and appear only when their corresponding content overflows.
On phones, edge-anchored behind-title artwork reserves room next to the
title where possible; intentionally overlapping artwork keeps its layer.

ARTWORK MARGINS AND HEADER INDENT
---------------------------------
Images and drawings respect the notebook writing margins and do not
touch the spiral binding. Paper rules are painted behind header artwork.
In the header, Tab inserts a real tab at the caret or selection start;
Shift+Tab removes a preceding tab. The Increase/Decrease indent buttons
also work in the header. No ordinary spaces are inserted. Text and
tables remain fixed when adding artwork.

RESIZE OBJECTS IN THE DRAWING EDITOR
------------------------------------
Choose Move, then tap a stroke or shape, or drag a selection box from
empty space around multiple marks. Drag inside the selection to move it.
Drag a corner handle to resize proportionally, or a side handle (on
larger selections) to stretch width or height. Undo and Redo work for
each committed resize. Handles are only shown inside the drawing editor,
never in the inserted drawing or on the notebook paper.

FULL-SIZE ARTWORK NEXT TO SELECTED TEXT
--------------------------------------
Select the text, then choose Next to text — Left or Right. The selected
image or drawing width is retained even when the adjacent text is close.
If a paper edge is too close, the artwork slides inward rather than
shrinking, and may overlap text, tables or the header. Only physical
paper dimensions limit the size. Choose In front of text or Behind text
to control the layers. Header images and drawings also use their chosen
size, and can extend over the note body without shifting any text.
Drawing insertion now offers 25%, 50%, 75% and 100% paper widths.
Existing artwork regains its saved requested width after loading.
Opaque pictures may cover the ruling without changing its spacing.

BESIDE TEXT WITHOUT REFLOW
--------------------------
Click or highlight the line in the notes, then choose Add image or Add
drawing. Choose Beside text (left) or Beside text (right) in the position
controls. The artwork is fitted to the unused space next to the line,
including the blank space across nearby lines. It never inserts a
paragraph, shifts text, changes a table, adds a border, or changes the
paper rules. Tables and existing artwork are treated as occupied space.
If the chosen side is full, the editor asks you to choose another side
or an ordinary left/right/center layer. Images may be reduced to fit.
The position and text anchor are saved; when a narrower screen has no
room, existing beside-text art is temporarily displayed behind the text
rather than pushing it aside. The saved position is not overwritten by
this fallback. Header left/right placements also fit the empty margin
around the existing title instead of changing its layout. Ordinary front
and behind layers remain available. Opaque images can cover portions of
the paper lines, but do not change their spacing. Update both devices
before syncing.

NON-SHIFTING IMAGE AND DRAWING INSERTION
---------------------------------------
New images and drawings in the notes default to In front of text.
These are page-level overlays at the selected line and do not add a
paragraph, change table cells or push the existing text down. Behind
text provides the same fixed placement while keeping text in front.
Copy/paste of images also defaults to a non-shifting layer. Existing
flowing images retain their existing layout. New images and drawings
and fixed-artwork resize controls allow only In front of / Behind text.
Artwork-only edits save without changing table borders, row spacing,
or the ruled-paper background. Artwork has no selection frame, border,
shadow, or added padding on the paper. The item picker and separate
action buttons indicate selection. Transparent drawings let the ruled
paper show through; opaque parts of a photo naturally cover the lines
under those pixels, without changing the underlying rule spacing.
Header pictures fit in the original header height instead of expanding
it. They default to Behind title and can be placed left, right or below
within the available header space. Resize them or choose Front/Behind
using the header item controls. Large images may be fitted down to keep
the rest of the paper in place. Overlaid artwork may overlap words;
choose a behind layer if needed. Existing header art is also fitted to
the fixed header height. Update both devices before syncing.

INSERT IMAGES AND DRAWINGS BY SELECTING THE HEADER
-------------------------------------------------
Highlight the title text, or click/tap inside the header, and use the
ordinary Add image or Add drawing button in Notebook tools. The editor
will say Add image to header or Add header drawing. Select left, right
or below the title, then insert. Highlighting the title selects the
destination; it does not delete or replace the title words.
Click/tap in the lined notes before using the same buttons to insert
there instead. Paste image, Paste drawing and Paste copied or cut item
also route pictures to the selected header. The separate Header images
and drawings controls are still available for managing existing items.
Update both devices before syncing.

HEADER IMAGES AND DRAWINGS
--------------------------
In Notebook tools > Header images and drawings, choose Add header image
or Add header drawing. The latter opens the same drawing editor, including
custom colors, shapes, Move, Eraser, Undo, Redo and clipboard tools.
Select the inserted item by tapping it or using the header-item dropdown.
Choose Left of title, Right of title or Below title and adjust Size.
Header artwork fits inside the existing header; it does not expand the
header or shift the title and notes. Choose Behind title or In front of
title using the Layer control.
Select a drawing and choose Edit drawing to reopen and save the artwork.
Copy item and Paste into header work with the notebook clipboard; copied
images can also be pasted from the system when browser permissions allow.
Paste an image while the title is focused using the native paste command.
Remove item deletes only the selected header artwork. Clear page removes
the title, artwork, annotations and body notes after confirmation.
Header artwork is stored separately on each page with its title, and is
included in local saves, backups, device sync and editable PDF export.
Update both devices before syncing. Header artwork has its own placement
options; the existing body image layout and layering options are unchanged.
Each header supports up to 24 items, each at most 10 MiB.

IMAGE AND DRAWING LAYOUT UPDATE
-------------------------------
Tap or click any image or saved drawing and choose Layout, or use Notebook
tools > Insert > Image size and layout. Select a placement:
  Own line                       original block layout
  In line with text              insert at the typing cursor
  Image left — text right        wrap words on the right
  Image right — text left        wrap words on the left (changes layout)
  In front of text               overlay words/other images
  Behind text                    show words above the image
The selection action bar also has Bring to front and Send to back. These
change the image's layer relative to text and other layered images.
Use the Select a picture or drawing dropdown in Notebook tools to select
a picture behind text, even if words cover it. For side-by-side placement,
choose a smaller display width. New drawing placement is available in the
drawing editor before inserting. Images stay anchored at the selected
text/paragraph, not arbitrary free-floating page coordinates. Layout and
layer choices are saved with the image, including backup, copy/paste,
device sync and PDF export. Upgrade both devices before syncing.
 
DIRECT PAGE ANNOTATIONS
-----------------------
On any notebook page, choose Annotate in the independent Annotation tools
panel to the LEFT of the notepad. It is not part of the paper or the Notebook
tools panel. On small screens it becomes a narrow, sticky left-side rail.
Select Pen for freehand marks, Line for straight lines, or Circle for circles
and ovals. Choose a custom ink color and pen width. Drag directly across,
below, or around your written words or the notebook header/title with a
mouse, finger or stylus. The same tools work in both areas; header marks
follow the title text and are included in saved pages and PDF exports.
Choose Move, then drag an existing annotation to reposition it within the
header or notes. A moved mark reanchors to nearby text.
Eraser removes ink marks, not the words. Undo, Redo and Clear ink affect
only annotations. Choose Done to resume typing or scrolling.
The separate Add drawing window and all of its shapes remain available.

Marks save with the individual notebook page and are included in backups,
device sync, and PDF exports. Marks over words are anchored to the nearby
text so they can follow layout changes. A line/circle may split across lines
if the words wrap differently on a phone; significantly edited/deleted text
may require redrawing a mark. Margin marks use page-relative positions.
Update both devices to this version before syncing annotated pages.
 
DRAWING AND SHAPES UPDATE
-------------------------
Choose a shape from the Shape menu, then press and drag across the canvas
with a mouse, finger or stylus. Choose the border color using Color and the
border thickness using Size. For closed shapes, enable Fill and pick a
separate fill color, or leave Fill off for a transparent interior. The menu
includes lines, arrows, rectangles, squares, circles, ovals, triangles,
diamonds, pentagons, hexagons, stars and hearts. Undo or redo a shape
the same way as a pen stroke. Choose Move, then drag a shape or stroke to
reposition it. To move several strokes, drag a selection box from empty
space, then drag inside the box. Undo and Redo also cover movements.
Drawings remain transparent PNGs: touching/overlapping pixels can move
together, including when editing older drawings. Copy/paste and saving
work the same as before.

In Notebook tools > Drawing, tap Add drawing. Draw with the mouse, finger
or stylus. Choose any color using the color picker and adjust brush size.
Pen, Move, Eraser, Undo, Redo and Clear are available. Insert drawing saves a
transparent PNG on the selected notebook page using existing image storage.
Tap a drawing to select it; Edit drawing opens it again without changing the
original until Save drawing. Drawings use the existing image size/alignment
tool, offline backups, PDF export and device sync.

Computer: Select a drawing and press Ctrl+C / Command+C. Place the cursor
on another page and press Ctrl+V / Command+V. In the drawing editor use the
same shortcuts, or use Copy drawing / Paste drawing. Phone: tap the drawing
and use Copy drawing, then use Notebook tools > Drawing > Paste drawing
(or Paste copied or cut item in Insert). Native paste works when the browser
allows image or rich-text clipboard access; the in-app buttons work without
system clipboard permission. Copy and paste reuse entire drawings, not selected
individual strokes. A copied drawing is stored locally on the device.
 
FAST RESTORE AND DEVICE SYNC UPDATE
===================================
Back up both devices, close old tabs, and follow SYNC-SETUP.md. Use Upload This Device on the authoritative laptop copy, then Download GitHub Copy on the phone. The IndexedDB format now stores separate sheets and includes a background backup reader. Older JSON backups are still supported.

IMPORTANT STORAGE UPGRADE — READ FIRST
- If a page shows the old storage-full warning, download that page (.md) before refreshing. Unsaved content cannot be recovered from the ZIP or migrated from browser storage.
- Back up all saved notebooks before updating. Close other old-version notebook tabs on both devices.
- Deploy all files to the same existing public GitHub Pages repository and URL. Keep your existing .git folder. Do not clear site data.
- Saved localStorage notebooks migrate automatically on first open. The old notebook entries are removed only after their copy has committed to IndexedDB. Other apps' data is untouched.
- Wait for "Saved on this device" before closing a page. Open Notebook tools > Storage Manager for estimated browser usage, persistence request, backup and retry.
- Local storage capacity is determined by the browser. Per-image limit: 10 MiB. Device Sync uses compressed, incremental page chunks with no fixed total-notebook size cap; browser memory, storage quota, GitHub limits and the manifest size still apply. Local backup uses the existing JSON format.
- Update both devices before reconnecting sync. Your existing private repository and valid token still work. See SYNC-SETUP.md for details.

SPIRAL NOTEPAD — Version 33 (IndexedDB storage upgrade)

1. Extract the ZIP. Open index.html in your browser. No internet, server, installation or external libraries are needed.
2. Type a header and notes on the ruled paper. Select text and use the toolbox to format it. The notebook header is the title; there is no heading-style selector. Tab indents selected text or inserts a tab at the caret; with no selection in a table, Tab navigates cells.
3. Download notes (.md) exports Markdown, including the notebook title, bold, italics, strikethrough, lists, links and Markdown tables. New tab indentation is exported as nonbreaking spacing so leading tabs do not create Markdown code blocks. Existing blockquote formatting is preserved. Tables and strikethrough use common GitHub-flavored Markdown syntax.
4. Notes save automatically in IndexedDB when your browser allows it. GitHub Pages is the recommended stable origin. To keep existing notes, replace the original HTML, CSS and JS files in the same folder instead of moving the site; local-file storage varies by browser. Back up your notes before replacing any files.
5. The Spiral Notepad title text aligns exactly with the editable paper header. The Offline badge sits beside the title without shifting its center. The toolbox is on the right on wide screens and above the paper on narrow screens. Clear notes requires confirmation.

The project also includes notebook-storage.js, device-sync.js, device-sync.css, and a bundled Markdown parser. Deploy every file.

Table tools: Click Insert table, then hover or tap a cell in the 5×5 size grid. Click to insert; for custom sizes use Insert table… . Click an existing table cell and open the table menu again. Edit table offers Insert (column left/right, row above/below), Select (table/column/row), and Delete (table/column/row). Selection is highlighted blue; Ctrl+C copies the selected cells as tab-separated text, Delete/Backspace clears their contents, and Escape cancels selection. Structural deletion uses the menu. The first row is the Markdown header. Structural edits are not guaranteed to be undoable with Ctrl+Z. The menu expands within a floating panel to fit smaller touchscreens.

Text alignment: highlight exactly the words to align, then choose Left, Center or Right. Selected words occupy their own aligned line; unselected words retain their previous alignment. With no highlighted text, the current paragraph (or existing aligned fragment) is aligned as before. The editable notebook header remains centered. Alignment is saved locally. Markdown has no native paragraph alignment, so aligned paragraphs are exported as HTML blocks inside the .md file; Markdown viewers may strip alignment styles. Table column alignment uses Markdown syntax when possible, and differing cell alignments use HTML tables.

Notebook tabs: Add tab creates an independent page with a colored divider. Type the page header to automatically rename its divider. Click a divider to switch pages; each page keeps its own header, formatting, tables and notes. Use Tab color for presets or a custom color. Delete tab removes the active page after confirmation; at least one tab remains. Clear notes and Markdown download affect only the active tab. Existing version 7 notes in the same browser storage are migrated to the first tab. All tabs, colors and the current page are saved together when local storage is available.


Link preview: Insert link as usual. Hover over any linked text to see its full web address and Ctrl+Click hint. Click the address in the preview, or Ctrl+Click the linked text (Command+Click on Mac), to open in a new tab. Normal clicks allow editing without navigating away. On touchscreens, tap the linked text and then tap the address. Ctrl+Enter (Command+Enter on Mac) also follows the link when the caret is inside it. Escape or clicking elsewhere dismisses the preview. The notebook itself remains offline; visiting external websites requires internet access. Link previews are not included in Markdown downloads or saved notes.

Version 10 (historical limit, now 10 MiB): Add image inserts local PNG, JPEG, GIF, WebP, BMP and AVIF files (up to 3 MB each). Animated GIFs retain animation. Images are stored in notes as data URLs, including in Markdown exports. Some Markdown viewers block embedded data URLs. Browser local storage has a total quota; if saving fails, the status bar warns you and you should download your current pages before closing.
Add page creates a new blank page in the selected divider. Previous/Next below the notebook navigate pages. Delete page removes only the current page after confirmation. The currently displayed page header names its tab. Switching pages updates the tab name; a blank header uses the divider’s default label. Download page exports the current page, and Clear page clears only the current page. Previous version data is migrated when available in the same browser storage location. Extracting to a new folder can use a different local storage location.

Version 11 (historical limit, now 10 MiB): The Add image button has an always-visible 3 MB per-image warning below it. Oversized images are rejected with a message showing the selected file size. Total offline browser storage remains limited.

Version 12: Add image opens a size preview before insertion. Small (25%), Medium (50%), Large (75%), Full width (100%), Original (fit to paper), or Custom (1–100% of the writing area). Aspect ratio is preserved; tall images remain capped at the existing display maximum. Click an inserted image and use Image size, or double-click it, to change its display width. The chosen size is saved with the page and exported using HTML image width inside Markdown; some Markdown readers may ignore it or block data URLs. Display size alone does not reduce file bytes. Oversized JPEG, PNG and BMP files can be explicitly compressed to fit the 3 MB per-image limit; compression can reduce quality and flatten animation. GIF, WebP and AVIF must already be within the limit to avoid losing animation. Total local storage still depends on the browser.

Version 13: Image size and alignment includes Left, Center and Right with a live preview. Choose before inserting, or click an existing image and use Image size and alignment (double-click also works). The image alignment is independent of paragraph alignment and is saved per page, including after switching tabs. Full-width images have no visible horizontal difference. Markdown exports aligned images with HTML margin styles, which some readers may ignore.


Version 14: Download page (.md) exports the notebook header as a centered HTML h1 heading, using both align="center" and CSS text-align. The rest of the page remains Markdown as before. Markdown has no native heading alignment, so viewers that strip HTML or alignment attributes may display the title left-aligned or as source text. The title is escaped safely as literal text, and a blank header is omitted. The notebook layout and saved-data format are unchanged.

Version 15: Highlight the exact text you want to indent and press Tab or Increase indent. One real tab character is inserted immediately before the selection; the selection remains highlighted, and earlier text and paragraph formatting are left alone. Press Shift+Tab or Decrease indent to remove one immediately preceding tab. With no selection, the same actions operate at the caret. A selection across lines receives a tab at its beginning, not at every line. Existing paragraph indents from older versions are not converted. Table navigation with a collapsed selection is unchanged. Tab characters save with the page; Markdown exports them as four nonbreaking spaces for visual indentation (reader support may vary).

Version 16 — Import Markdown
Use Upload page (.md) directly above Download page (.md). The imported document is opened in the active tab, using the empty current page or creating a new page if it already contains notes. The first heading becomes the centered notebook header; otherwise the filename is used. Standard Markdown, tables, links, alignment HTML from the notebook and supported embedded images are imported locally. Images referenced by an external URL or local file path and embedded images exceeding 3 MB become visible placeholders; use Add image to restore them. The import limit is 16 MB per Markdown file, and browser storage limits still apply. The bundled Marked parser is MIT licensed (see MARKED-LICENSE.md). No internet is required for import.

Version 17: Selection-only alignment preserves rich formatting and keeps the selected words highlighted. A partial selection occupies its own line, rather than shifting the whole sentence. Multiple selected lines are aligned within their existing paragraphs, lists or table cells. The alignment is saved and exported as HTML inside Markdown, and imported by the notebook. Markdown viewers may ignore HTML styles. Selection-only alignment uses structural editing; browser undo is not guaranteed.


Version 18 — layout-preserving Markdown download
The existing Download page (.md) button now exports the original rich HTML structure with inline formatting, including centered header, exact line breaks and tabs, selected-text alignment, tables, image sizing/alignment, notebook typography and ruled paper background. No buttons or editor layout changes. Markdown viewers differ: some strip inline CSS, HTML, data URI images or print backgrounds. For the most reliable editable round trip, upload the file into Spiral Notepad with its existing Upload page (.md) button.

Version 19 — table cell visibility
All tables use a pale blue header, alternating white and light blue-gray body rows, and solid cell borders. Opaque fills hide paper lines inside the table. Existing tables automatically receive these colors; no extra buttons are needed. Markdown exports include matching inline colors and borders (not temporary blue selection highlights). Viewers may override styles or omit printed backgrounds.

Version 20 — Table design
Click inside a table, then choose Table design below Insert table. Pick from eight style previews, choose a table accent color and border layout, and toggle header/total rows, first/last columns, banded rows/columns. Set or remove custom cell shading for the current cell, selected cells, row, column or whole table. Click Set shading or Remove shading to stage the change, then Apply design to save. Cancel leaves the table unchanged. The preview shows up to five rows and six columns. Designs are saved with each table and retained in HTML-capable Markdown exports and reimports. Existing tables use the soft blue design until changed. Markdown viewers may override styles, and structural formatting changes may not be undoable using Ctrl+Z. Back up important pages before moving to a new folder because file-based browser storage may not carry over.

Version 21 — Table border editing
In Table design, choose a border scope, layout, weight (0.25–6 pt), line style, and custom color. Click Set borders to preview, then Apply design to save. Uncheck Replace existing borders to modify only the selected edges. No borders removes all edges in the scope. Reset custom borders restores the current table design's default stroke and clears local overrides. Neighboring cells share edges. Saved pages and exported Markdown retain validated border metadata and inline styles. Markdown viewers that restrict inline CSS may not match the notebook.


Version 22 — Insert cells with matching formatting
New rows inherit the corresponding cells’ custom shading, alignment and local border formatting from the row beside which they are inserted. New columns inherit formatting from the selected column, row by row. Table-wide styles and alternating bands still follow their normal positions; new cells remain empty. Temporary selection highlights are not copied. Saved pages and Markdown exports retain inherited formatting. Back up existing pages before moving to a new folder.

Version 23: After tables, the editor automatically adds only the spacing needed to return subsequent text to the ruled-paper grid. Recalculates after row/column edits, typing, border changes, page loading and resizing. Table formatting is unchanged. Markdown export includes the calculated spacing; reimport recalculates for the current notebook width. External viewers may override CSS.

Version 24: The editable notebook header is blank until you type a title. The header area, tab labels, saved titles and Markdown export remain unchanged.

Version 25 — Bulk table rows and columns
Click a cell, then Insert table → Edit table → Insert or Delete. Choose the row or column action, enter a quantity, and confirm. Insert up to 100 rows or 50 columns per operation (repeat if needed); all new cells are blank and inherit adjacent shading, borders and alignment. Delete a chosen number starting with the selected row or column, in either direction. The dialog shows the exact range and warns if the entire table will be removed; it rejects quantities beyond the available rows or columns. Cancel leaves the table unchanged. Selection commands and the existing Delete table command are unchanged. Structural edits may not be undoable; keep a Markdown backup.

V26 — precise cell shading
Click a cell or select text in it, open Table design, then Cell shading > Current cell only. Selected cells only supports Shift+click rectangular ranges and Ctrl/Cmd+click individual cells. Directional options shade the starting cell and the rest of its row or column in that direction. Use the live preview to choose cells (in Selected cells mode, tap/click to toggle). Dashed outlines indicate the shading scope, not exported borders. Set shading, then Apply design.


Version 27 — Align all table text
Click any cell, open Table design, then choose Left, Center or Right in Table text alignment. The live preview updates for all cells, including header cells. Apply design commits the change; Cancel leaves the original alignment unchanged. Individual text alignment outside Table Design still works as before. New rows and columns inherit adjacent alignment. Alignment is saved and exported with the page; HTML-capable Markdown viewers are required for matching formatting.

Version 28 — Separate subject notepads
At the top of Notebook tools, type a Current subject name to rename the current notebook (press Enter or click away to commit). Add new notepad creates a separate blank notebook in a new browser window or tab, as chosen in its dialog. Each subject has its own colored dividers, pages, images and tables. Browser tab/window titles show the subject and save status (Saved, Unsaved, or Updated elsewhere). Other saved notepads lists subjects stored under the same site or local file, and Open notepad reopens them. Browser settings may control window behavior; if a popup is blocked, use the provided link. Opening the same subject twice is discouraged: the app refuses to overwrite a newer saved copy from another window. Download unsaved pages before reloading. The existing original notebook retains its original storage key; other notebooks use independent keys. Browser storage quotas are shared, and file-based storage may not persist if the app folder or browser changes. Export important pages as Markdown backups. All code remains offline.


Version 29 — Delete entire notepad
In Notebook tools > Notepads, click Delete notepad to permanently delete the current subject. The confirmation shows its name and the number of dividers and pages in the current window. Cancel leaves the subject untouched. Confirm removes its saved content and opens another saved subject, or a new blank notepad if none remain. To delete another subject, open it first. Other subjects are unaffected. Old windows and bookmarks cannot recreate a deleted subject automatically; another open copy may still let you download notes from memory, but cannot save them back. Deletion requires working browser storage. Export important pages before deleting or changing the app folder.

Version 30 — Text size
Use Text size in the toolbox to change the notebook header (12–64 px), selected text, all regular notes on the current page, one table cell, or all cells in the current table (10–26 px). Table Design also has a staged Table text size option. Sizes are saved and exported with Markdown HTML. Text sizes are bounded to fit existing paper lines.

Version 31 — text formatting persistence
- Saves explicit inline font weight, italic/normal style, strike/underline and font sizes in addition to semantic formatting tags and alignment.
- Table theme font weights act as defaults, so manually applied styles (including normal weight in a header) survive repainting and theme changes.
- Retains editable formatting separately from visual Markdown export CSS, preventing inherited or theme styles from becoming fixed overrides when imported again.
- Existing notes with intact formatting remain compatible. Previously discarded formatting cannot be recovered automatically.
- Browser preview regression tests cover actual toolbar commands, per-cell and selected text styles, page switching, simulated storage restoration, table-wide sizing, and Markdown round-trip. Direct file URL navigation was blocked by the test environment.
- Click the header and use the existing Bold, Italic and Strike buttons to style the whole title; Clear formatting restores its defaults. The title remains centered. Header style and size survive page changes, saved storage and Markdown export/import. The header is a plain single-line input, so partial title formatting is not supported.
- Additional browser-preview tests used the actual formatting buttons and the Markdown download/upload controls to verify header styling and size. Storage restoration was simulated. External Markdown viewers may ignore embedded HTML or CSS.

Version 32: Font family under Text style supports the centered header, highlighted text, all regular notes, a current cell, the current table, or the entire page. Table Design also has a table-wide font selector. Changes retain size, emphasis and alignment. Fonts are local system fonts with fallbacks; no font files or external downloads are required. Fonts are stored in saved pages and Markdown HTML exports; other Markdown readers may ignore font styles.

Version 33 — Text color
Highlight text on the paper or within table cells, then choose Text color in Notebook tools. Pick a preset or custom color and Apply color. Only the highlighted text changes. Click the header first to color the entire title. Text color is saved separately from table shading, and preserved in Markdown exports and imports. Some external Markdown viewers may ignore HTML colors.

Version 35 — Touchscreen table grid
Tap a square to insert its row/column size, or slide a finger across the grid and release on the desired square. The preview updates while dragging. Release outside the grid or cancel the gesture to leave the page unchanged. Mouse hover/click and keyboard activation remain supported. The original editor selection is preserved when opening the table picker. Existing table editing and custom-size insertion remain available.

Version 36 — Text highlighter
Use Text highlighter under Text style. Highlight selected words on paper or in tables, all notes, the current table, the header, or the entire current page. Pick one of 15 preset colors or a custom color, then Apply highlight. No highlight removes the marker from the chosen scope without changing text color or cell shading. The single-line header supports whole-title highlighting only. Highlight colors are saved in the notebook and exported as inline HTML in Markdown; external viewers may ignore background colors.

Version 37: Divider labels now follow the header of the current page in each divider, including later pages. Updates happen as you type, after Markdown import, and on reopening or switching pages. Empty headers remain blank on the paper and use the existing default divider label. No storage schema changes.


Duplicate table
---------------
Click or tap any cell (or use Insert table > Edit table > Select > Table). Open Insert table > Edit table > Duplicate table. An independent copy is inserted directly below the original, including contents, empty cells, table design, and text formatting. The copy is automatically saved using the existing notebook storage.


Copy and paste tables
---------------------
Select a cell, then Insert table > Edit table > Copy table. Go to the desired page or notepad, tap a blank paragraph (or select a paragraph or existing table), then Insert table > Paste table. The pasted copy is independent, and all supported formatting is retained. The table is placed at a blank paragraph or after the current paragraph/table; if there is no caret it is appended to the page. The app clipboard uses IndexedDB on this browser and is not synchronized to other devices. If that storage is unavailable, copying is limited to the current window. Duplicate table still inserts a copy directly below the original.

TAB ORDER UPDATE
- Add tab inserts a new divider immediately after the active divider.
- Drag a tab with a mouse to move it. On a touchscreen, hold the tab for about 300 ms, then drag. A quick sideways swipe scrolls the tab strip instead.
- A blue marker indicates the insertion position. Hold near either edge of the tab strip to scroll to hidden tabs during a drag.
- Keyboard: focus a tab and press Alt + Left/Right to move it one position.
- Reordering preserves all sheets, colors, formatting, and the active tab. The existing notebook storage and sync snapshot retain the new array order. No migration or new token is required.
- Browser gesture tests used simulated IndexedDB storage. Real iPhone Safari and live GitHub Pages were not tested.


BACK TO TOP AND GO TO BOTTOM
- A floating Back to top button appears at the bottom-right once you scroll down 240 pixels. Tap or click to return to the top; reduced-motion settings skip the animation.
- Go to bottom appears beside Back to top whenever the current notebook paper extends below the visible browser window. It jumps to the bottom of the paper (not the tool panel below it on small screens) and hides when the end is visible. The controls update when the page grows, shrinks, or changes.
- These are view-only controls outside the notebook. It leaves saved highlights, text formatting, current page, tabs, and storage unchanged. Mouse/touch activation preserves the editor text selection for further formatting.
- No new storage or GitHub configuration is needed.


PASTE IMAGE UPDATE
- Copy an actual image, click or tap the notebook paper and press Ctrl+V (Windows), Command+V (Mac), or use the phone Paste menu. The image size and alignment dialog opens. Confirm Insert image.
- Alternatively use Notebook tools > Insert > Paste image. The browser may request clipboard permission; if unsupported, use the normal paste command.
- Images are embedded locally and saved/synced by the existing storage system. The 10 MiB per-image limit remains.
- With text selected, the image is inserted after the selected paragraph (or table) without replacing selected words or their formatting. A caret inserts at its position. Plain-text paste is unchanged.
- Some sites supply only an address or block retrieval. Copy the actual image or paste a screenshot. GIF animation is preserved only if the clipboard provides the original GIF.
- No new repository or token required.


SELECTED ITEM CUT / DELETE UPDATE
- Tap or click an image to select it. Use Backspace/Delete, Ctrl+X (Command+X), or the floating Cut/Delete buttons.
- For tables, tap a cell and open Insert table > Edit table > Select > Table / Cell / Row / Column. Use the same shortcuts or buttons. Selecting the whole table removes it; selecting individual cells clears their contents while retaining table structure and cell design.
- Cut retains an app-local clipboard; use Insert > Paste cut item on the destination page (tap a destination table cell for cut cells). It also attempts to write the system clipboard; browser permissions and clipboard format support vary.
- Cut items are saved to IndexedDB when available and are not synchronized to GitHub. If shared clipboard storage fails, the item is kept in the current window until it closes.
- Pasting cut images/tables uses their original saved formatting and a paragraph boundary; pasting cut cells preserves the destination table design and asks before replacing nonempty destination contents.
- Unselected text and applied highlight colors are not modified. The existing Paste image and Copy/Paste/Duplicate table tools remain.

COPY AND PASTE SELECTED CELLS AND TABLES
- Use Insert table > Edit table > Select to select a cell, row, column or whole table.
- Press Ctrl+C (Command+C on Mac) or tap Copy in the selection toolbar. The original remains unchanged.
- Tap a destination cell and press Ctrl+V / Command+V, use the native Paste command when supported, or choose Insert > Paste copied or cut item. The table automatically adds any rows or columns needed for the copied group. Confirm before replacing nonempty cells.
- For a whole table, tap a blank paragraph and paste. The entire table design is retained.
- Cell copies include rich text and explicit cell-level formatting. The destination table keeps its overall theme and existing cells; it expands only as needed.
- If a browser strips rich clipboard data or blocks system clipboard access, use the selection toolbar Copy and Paste copied or cut item. The app clipboard is stored locally in IndexedDB and is not synced.

TABLE CLIPBOARD: CELLS, TABLES OR WORDS
---------------------------------------
Select cells using Insert table > Edit table > Select, or highlight table text directly with a mouse or the phone selection handles. A selection bar offers Copy cells (or Copy table) and Copy words. Structural copy keeps the table or cell contents and formatting, while Copy words copies only text. A partial word selection uses text copy by default; a full-cell or multi-cell highlight uses structural copy.

Use Ctrl+C / Ctrl+V (Windows), Command+C / Command+V (Mac), or native Copy / Paste on a phone. To explicitly choose words-only, tap Copy words in the selection bar. To explicitly choose structure, tap Copy cells / Copy table. If the phone strips rich clipboard data, the app may ask whether to use its matching locally copied table or paste words only. If system clipboard access is blocked, use Insert > Paste copied or cut item. The app clipboard is local to the device.

For cells, tap the first destination cell; the destination table automatically grows to fit the copied cells. If you paste into a blank paragraph outside a table, the copied cells form a new table. Whole tables are inserted as independent tables without removing existing content. Confirm before replacing populated destination cells. Original highlighter colors are retained.

DEPLOYMENT: Replace index.html, script.js and style.css in the existing public GitHub Pages repository. No database migration or new GitHub token is needed for this change. The ZIP includes all site files.

TEXT STYLE SHORTCUTS AND TABLE SELECTION
Select ordinary words, a table cell, multiple cells (including nonadjacent cells), a row, a column, or the whole table. Use the Text style buttons or Ctrl/Command+B (bold), Ctrl/Command+I (italic), Ctrl/Command+U (underline), Ctrl/Command+Shift+X (strikethrough). Ctrl/Command+Shift+L/E/R changes alignment; Ctrl/Command+Shift+7/8 selects numbered/bulleted lists. Touch devices can use the same toolbar; native format events are handled where supported by the browser. Existing highlights and other formatting are retained when toggling an individual style. Select the desired cells before applying size, font, text color or highlighter. Clear formatting intentionally removes formatting. The header uses whole-title text styling; alignment and lists apply to the paper and tables, not the single-line title. No storage schema or synchronization setup changes are required.


AUTOMATIC TABLE EXPANSION ON PASTE
- Select a row, column or a group of cells and copy it. Click or tap the top-left destination cell, then paste using the keyboard, device paste menu, or Insert > Paste copied or cut item.
- If the copied cells extend below or to the right of the table, the missing rows and columns are created automatically, including when both dimensions need to grow. Existing content outside the pasted cells is not replaced.
- If the copied group overlaps populated cells, confirm the replacement before the table grows; cancelling leaves it unchanged. To append without overwriting, start in an empty destination cell.
- The table uses its existing theme and the pasted cells retain their copied design and rich text, including highlighter colors. Whole-table paste and words-only paste work as before.
- No storage migration is required. Replace index.html and script.js in the existing GitHub Pages repository. The changed script URL ensures browsers request the new version.


EMPTY TABLE CELL SELECTION
- Click or tap an empty cell to select it; use Shift-click or Ctrl/Command-click to select groups, including empty cells. Drag across blank cells with a mouse to select a rectangle.
- Copy cells preserves their existing borders, shading and text styles. Use Ctrl/Command+C or the selection toolbar, then paste normally or use Insert > Paste copied or cut item if the phone clipboard does not retain table information.
- Type immediately in a single selected blank cell to edit it normally. Select populated cells as before.
- Delete/Backspace removes an all-empty cell selection after confirmation. Filled or mixed selections retain the previous keyboard clear-contents behavior. The Delete cell(s) button structurally removes the chosen cells after confirmation, whether filled or empty. Cut continues to clear contents instead of removing cells.
- Automatic expansion on paste, highlighter colors, storage and device sync remain in place. Replace index.html and script.js in the same GitHub Pages repository.


COPY AND INSERT COMPLETE ROWS OR COLUMNS
- Click/tap a source cell. Open Insert table > Edit table > Select > Row or Column, then use Copy row/column or Ctrl+C / Command+C. To select several complete rows or columns on desktop, choose Row/Column first, then Shift-click another row/column (or Ctrl/Command-click to toggle separate rows/columns). For multiple rows or columns on a phone or laptop, choose Rows… or Columns… in the same Select menu, then choose the count and direction. Complete highlighted row/column groups are also recognized.
- Click or tap a cell in the same table or a different table. Paste using Ctrl+V / Command+V, phone Paste, or Insert > Paste copied or cut item.
- Copied rows are inserted directly BELOW the destination row. Copied columns are inserted directly to the RIGHT of the destination column. Original content is shifted, not overwritten. Missing rows/columns are added to fit the copy; pasted blank cells, rich text, borders and shading are retained.
- Copies of ordinary cell selections still paste into destination cells and expand as needed, with the existing overwrite confirmation. Whole-table paste and cut retain the previous behavior. No sync setup or storage migration required.
- Replace index.html and script.js in the existing GitHub Pages repository.


NATIVE TABLE ROW/COLUMN COPY AND PASTE
- Choose Row/Rows or Column/Columns in the table Select menu. On Windows use Ctrl+C, then click a destination cell and Ctrl+V. On Mac use Command+C / Command+V. Copying and immediately pasting without choosing a different cell inserts after the final selected row or column.
- On a phone, after selecting rows/columns, long-press a selected cell and choose the phone's native Copy command when it appears. Tap another cell, long-press for the native Paste command, and paste. A normal short tap leaves selection mode and allows editing.
- The app stores the row/column type in its structured clipboard. Inserting rows below or columns to the right keeps existing contents, borders, formatting and highlights. If a phone shares only plain text, the app may ask whether to insert the matching copied cells with formatting or paste words only.
- Some mobile browsers may suppress native clipboard menus or rich clipboard data. The existing Copy row/column and Insert > Paste copied or cut item buttons remain a fallback; no browser clipboard permissions or live phone behavior can be guaranteed.
- Replace index.html and script.js in your existing GitHub Pages repository.


COPY A CELL AND ADD IT AS A ROW OR COLUMN
- Select a single cell (Insert table > Edit table > Select > Cell, or highlight all its words; click/tap a blank cell), a group of cells, or complete rows/columns. Mouse dragging across cells selects filled and empty cells together.
- Use Ctrl+C / Ctrl+V on Windows, Command+C / Command+V on Mac, or the native Copy/Paste menus on a phone. Click/tap a destination cell before pasting, or duplicate at the current selection.
- A complete copied row or column is added below or to the right, automatically. For an individual cell or a partial cell group, Paste opens a choice: Add as new row(s) below, Add as new column(s) to the right, Paste into existing cells, or Cancel.
- New rows align the copy with the destination column; new columns align it with the destination row. Other cells in the new row/column are empty. The existing cells and their formatting remain in place. Paste into existing cells retains the previous overwrite confirmation.
- The native clipboard may be limited by a phone browser. The existing Copy cells and Paste copied or cut item tools use the same insertion choice and remain a fallback.
- Copy the selection again after installing the update so that the new clipboard format is used. Replace index.html and script.js in the same GitHub Pages repository.

LATEST UPDATE — PDF import and export
- Download page (.pdf) creates a real Letter-size PDF of the current notebook page, with multiple PDF pages for longer notes. Text, tables, colors, highlights, paper lines and images are drawn in their notebook layout. The visible PDF is image-based (text does not become selectable in ordinary PDF readers); GIFs appear as a still frame.
- The PDF also contains the original editable notebook page as an embedded JSON attachment. Upload that same PDF to restore editable text, tables, styles, highlights and original images. Printing/re-saving the PDF using another app may remove the attachment.
- Upload page (.pdf) also accepts older .md backups. External PDFs give two choices: preserve their page appearance as images, or extract editable text (not OCR, and not a full formatting/table reconstruction). External multi-page PDFs create separate notebook pages; imports into an occupied page are inserted after it. File limit 64 MiB; external PDF limit 100 pages. Original notebook storage and device sync are unchanged.
- Deploy ALL files and folders, including notebook-pdf.js and the pdfjs/ directory, to the same GitHub Pages repository. GitHub Pages serves the PDF reader's JavaScript modules and worker. Direct file:// opening now uses the bundled classic-script PDF reader and embedded binary resources, rather than blocked local ES modules. No PDF is sent to a server.
- PDF.js is Apache-2.0 licensed; see pdfjs/LICENSE and included resource licenses.

PDF FULL-PAGE BACKGROUND UPDATE: PDF exports fill the entire Letter sheet with the original notebook paper color and ruled lines, including the margins and blank area below notes. Content remains at its existing scale and inset; early page breaks retain full paper backgrounds. PDF import and embedded editable page data are unchanged.

FULL-BLEED PDF UPDATE: PDF pages now have zero outer PDF inset. Original notebook paper, including its header and ruled background, fills the entire Letter page; content retains its original proportions at full width. Deploy index.html and notebook-pdf-fullbleed.js together (and keep the other existing project files). Reload the website with Ctrl+F5 on Windows, then download a new PDF; old PDFs will not change.

MOUSE AND TOUCH COMPATIBILITY UPDATE
- Formatting and clipboard buttons preserve the last editor selection when a mouse click, phone tap, scrollbar, or dialog takes focus. Native word-selection handles and normal touch scrolling stay available; remembered word selection is shown on browsers supporting the CSS Highlight API.
- To select a cell rectangle without a mouse, tap a starting cell, then Table > Edit table > Select > Cell range…, then tap the final cell. Copy, cut, delete and formatting work on the resulting selected cells. This also works with a mouse; mouse drag and modifier-based selection remain available.
- Touch targets and horizontal scrollbar thumbs are larger on touch-capable devices. Horizontal bars remain usable with touch, mouse and keyboard. Table menus account for the visible viewport when the phone keyboard is open. Touch scroll does not intentionally clear a structural selection. Images remain selectable by tap/click, and tab dragging supports mouse, touch and pen.
- PDF import/export, full-page ruled PDF background, existing notebook data and sync are preserved. Native phone clipboard behavior depends on the browser and operating system; use the existing on-screen Copy/Cut/Paste controls if the native clipboard menu is unavailable.

FAST PHONE TAB SCROLLING: Touch/pen swipes move the horizontal strip at twice finger distance and quick flicks coast smoothly with bounded momentum; a new touch, wheel or keyboard action stops coasting. Hold briefly then drag to reorder as before, with faster edge scrolling during touch reorder. Mouse and keyboard behavior stay unchanged; reduced-motion preferences disable the coasting animation.

INSTANT PHONE TAB SCROLLBAR: The native phone tab scrollbar is replaced by a full-width direct-position slider when tabs overflow. Tap its track to jump to that position or drag its thumb from one end to the other to traverse every tab in one gesture. Direct tab swipes are now 3x finger distance, with faster flicks and edge scrolling. Desktop keeps its native scrollbar; touchscreens get the larger control. Tab order, notebook data, formatting and PDF behavior are unchanged.

PHONE TAB LAYOUT UPDATE: The direct-position tab scrollbar now sits above the colored divider tabs. The tabs are directly adjacent to the notebook cover again. Laptop layout, scrollbar speed and all previous functionality are unchanged.

MOVE ARTWORK BETWEEN LINES AND TABLES
Select a placed image or drawing, then choose Move under the selected-item
controls (or Move artwork in Notebook tools). For a header item, select it
from Header artwork and use Move artwork. Drag the image or tap a destination
inside the notebook, including another line, a table cell or the header.
Cancel move or press Escape to leave the original position unchanged.
The image remains a borderless overlay; table text, rows and columns are not
edited by the move. A cell drop remembers the target cell and its fractional
position. A behind-text image dropped on a table is placed in front so the
table's fill does not cover it. Artwork size and rotation remain editable.
Older inline pictures that take up space in text cannot be moved with this
tool; reinsert them as overlays first. Cell positions are stored using table,
row and cell indexes, so structural table edits can require repositioning.

SELECT AND RESIZE ANY ARTWORK
Use Select & resize artwork above the notebook tabs. Tap an image or drawing
anywhere on the page, or choose an item from the combined header/notes/table
list, including pictures behind text. Repeated taps cycle overlapping items.
Drag the temporary corner handle to resize proportionally; alternatively
enter a width percentage and choose Resize. The handle is never saved or
printed. The handle also accepts arrow keys. Choose Move to switch to the
existing move tool. Turn selection mode off to resume editing text. No
permanent outline is added. Overlay resizing preserves the artwork's rotation
and layer and avoids text and table reflow; older inline images may reflow,
and show a confirmation before resizing. Free-positioned artwork may shift
slightly to stay within the paper margins when enlarged. Header edge-title
spacing on phones is retained when changing artwork size.

DIRECT ARTWORK SELECTION
Click or tap a picture or inserted drawing directly anywhere in the header,
notes or over a table. No mode button is required. The temporary corner
handle appears immediately; drag it to resize. Click or tap outside the
picture to deselect. A dragged text selection, long press or double-click
on words still uses normal text selection. Repeat a deliberate tap to cycle
overlapping pictures; the optional Artwork list & size button also selects
covered items and allows exact width entry. The handle never appears in
saved notes or printed output.

DRAG SELECTED ARTWORK DIRECTLY
Click or tap an inserted image or drawing once to select it. A temporary
blue highlight appears, similar to selected text, with a corner resize
handle. Hold and drag the highlighted image itself to a new line, table
cell or header, then release. The existing artwork is moved, not duplicated.
Drag the corner handle instead to resize. No Move artwork button is needed.
Click outside the object to clear the highlight; it is never saved/printed.
On touchscreens, tap once and then drag the highlighted object. Ordinary
dragging/long-press text selection remains available outside that highlight.
Older inline images that occupy text space cannot be moved without reflow;
reinsert them as overlays. Header edge spacing on phones may adjust when
artwork changes regions, according to the existing mobile title layout.

STICKY-NOTE STYLE ARTWORK CONTROLS
Every inserted picture and drawing uses the same selected-object controls
in the header, body and over tables. Click/tap an item to show the temporary
blue outline. Drag the gold rotation knob to turn the object; the black
label shows the current angle in degrees. Drag the small gold corner grip
to resize proportionally. Drag the object itself to move it. The red X
asks for confirmation before removing the selected artwork. Click outside
to deselect without deleting. Controls follow the rotation of the object,
do not change note text or paper rules, and never appear in exported notes.
Raw annotation strokes remain editable through annotation tools; the artwork
controls apply to inserted drawings and images.

FILL DRAWINGS WITH ANY COLOR
The drawing editor now has a Fill tool alongside Pen, Move and Eraser.
Choose your desired color using the main color picker, select Fill, then
click or tap inside a closed hand-drawn shape or preset shape. Each tap
fills one connected region; tap other enclosed sections to fill them too.
Existing filled areas can be recolored. A fill that reaches the transparent
canvas edge asks for confirmation so an open outline cannot accidentally
fill the whole background. Undo and Redo work with each completed fill.
The preset shape Fill shape checkbox remains available for pre-filled shapes.

TRANSPARENT CANVAS AND INDIVIDUAL DRAWING OBJECTS
The drawing editor shows a grey/white checkerboard to preview transparency.
The checkerboard is CSS only and is not included in the inserted drawing,
clipboard PNG or print. Each new pen stroke and preset shape is an independent
editable object even when they overlap or touch. Choose Select / Move, tap an
object, or choose it from the Object list (ordered back to front). Drag to
move, use the resize handles, or use Rotation. Tap outside to deselect.
A dragged selection box chooses the topmost intersecting object. Undo/Redo
retain individual objects. Fill works on an individual enclosed object;
multiple-stroke fills may be separate objects. Eraser clears pixels to
transparency while preserving the remaining layers. PNGs saved from the
editor include private layer data so editable objects survive reopening,
notebook backup and sync. Existing flattened drawings can only be separated
into connected components; overlapping pixels in those older PNGs cannot
be reconstructed as their original shapes. External image apps/clipboard
conversions may strip layer metadata. The existing 10 MiB image size limit
still applies, and unusually large layered drawings may need fewer objects.

Annotation object selection update
----------------------------------
Choose Annotate, then Select / Move. Click or tap an individual pen mark, line
or circle in the header or notes to select it. Drag the mark to move it, drag
the gold square to resize proportionally, or drag the gold round handle to
rotate (the black label shows degrees). The red X removes only the selected
mark after confirmation. Undo/Redo work for transformations and deletion.
Selection outlines and handles never appear in saved content or PDF output.

Drawing editor individual selection
-----------------------------------
Use the single Select / Move button, then click or touch one pen stroke,
shape, or pasted drawing object. Drag the selected object to move it. The
gold corner square resizes proportionally, the round gold handle rotates
with a live degree display, and the red X deletes only that object. Tap
empty space to deselect. Undo/Redo work with these changes. The blue
selection outline and handles are editor-only, and the checkerboard is
only a transparency preview. Saved layered PNGs retain object angles for
future edits; older layered PNGs are still supported.

More page annotation tools
--------------------------
The separate Annotation tools panel now also offers Highlight, Arrow and
Rectangle. Highlight starts with translucent yellow and an independent
brush width; choose any color or thickness, then drag across words. Arrow
draws from the starting tail toward the end point. Rectangle draws a
border from corner to opposite corner. All work across the header and body
(including tables) without altering the text or paper layout. Select / Move
selects each individual mark for moving, resizing, rotation or deletion.
The new marks save with the page and are included in PDF rendering.

Full-paper annotation coverage
------------------------------
Annotate now covers the entire notebook paper, including the heading,
body, table cells, blank margins, and images or drawings on the page.
Drag continuously across the header/body boundary, or use Select / Move
to drag any existing annotation between these areas. All annotation tools,
including rotation, resizing, erasing and deletion, use the same layer.
When annotations are entirely over header or body text, the existing text
anchoring is retained where possible. Marks crossing the boundary or in
the paper margins use paper coordinates and are saved with that page.
They do not move the text, art, tables or paper lines. The PDF renderer
also includes the full-paper marks. Choose Done to return to regular editing.

PDF upload repair
-----------------
Extract the complete ZIP and keep the pdfjs folder and all its contents.
Upload page (.pdf) works with the normal PDF.js reader on GitHub Pages and
uses a lazy-loaded offline classic-script fallback when opening index.html
directly. The fallback stores fonts, CMaps and WASM resources locally.
PDFs exported by Spiral Notepad restore the editable page, artwork and
annotations. For other PDFs choose original appearance (page images) or
editable text. The existing 64 MiB and 100-page import limits still apply.
Complex PDFs may take longer when the local fallback processes them on the
main thread. Password-protected PDFs prompt for the document password.

PDF whole-artwork page breaks
-----------------------------
PDF export protects complete images and inserted drawings in the header
and body, including in-front/behind-text and rotated artwork. When an
image would cross a Letter page break, the exporter breaks before it.
For exceptionally tall artwork or overlapping images that cannot fit on
a normal sheet, the PDF uses a taller sheet to preserve the artwork and
layout rather than dividing it. Other PDF sheets remain US Letter.
The editable notebook and original image sizes/positions are unchanged.

Mobile annotation button label sizing
-------------------------------------
The phone-only annotation sidebar uses a smaller Annotate/Done label and
slightly smaller tool labels to prevent clipping. Safari text inflation is
disabled for the sidebar only, and the main button retains a 44 px touch
target. The desktop layout, paper size, and saved note fonts are unchanged.

RICH SELECTION CLIPBOARD UPDATE
- Select text in the notes and use Ctrl+C / Ctrl+V (Command+C / Command+V on Mac), or the Copy selection and Paste selection buttons in Notebook tools. The clipboard keeps supported font family and size, bold, italic, underline, strikethrough, colors, highlight, alignment, lists and links.
- You can select a mixed range containing text, multiple tables, pictures and saved drawings. Pasted notebook content remains editable. Whole-table and row/column/cell copy actions still work. Single images retain supported size and rotation; fixed artwork is positioned at the paste destination.
- For a direct pen annotation, choose Annotate > Select / Move, select the mark and use Copy mark / Paste mark (or Ctrl+C / Ctrl+V while annotating). Pasted marks remain editable and can be moved or resized independently.
- Cross-page and cross-notepad use: select/copy, open the destination page or notepad, tap a destination and paste. In-app clipboard buttons use local browser storage and work even if the browser blocks access to its system clipboard. Clipboard contents do not sync to another device.
- The header remains a single-line title with one shared text style and its existing 160-character limit, rather than supporting different styles for individual words. Copying a title to notes retains supported formatting within the note font-size range. Copying formatted body text into the header inserts its words.
- Clipboard permissions and HTML support vary by browser. If the keyboard/long-press system paste loses formatting on a phone, use Copy selection and Paste selection inside the notepad. External webpage images must be imported or copied as supported image files; unsupported HTML is filtered for safety.

HEADER ARTWORK KEYBOARD CLIPBOARD FIX
- Click/tap any picture or saved drawing in the header, including an item behind the title, or choose it in the Header images and drawings picker or Artwork list & size. The selected artwork is now a notebook-wide keyboard target.
- Ctrl+C (Command+C on Mac) copies that selected item. It also works on selected body artwork when the artwork selection/resize overlay has focus. Copy Selection and Copy Item buttons use the same clipboard.
- To paste into the header, click the title or select artwork in that header, then use Ctrl+V (Command+V). To paste into the notes, click a caret or select an item in the notes and press Ctrl+V. The app-owned clipboard can paste between pages, even if the browser restricts system clipboard permissions.
- Header-to-header copies keep their size, rotation, layer and original positioning settings. Same-position free/anchored duplicates may be shifted slightly so the new picture is visible and can be moved separately. For title-to-notes or notes-to-header artwork, size, rotation and layer are kept and placement is adapted to the destination region.
- Normal external clipboard data still uses browser paste events. Clipboard data from outside the browser is not automatically substituted with an old notebook item. Cross-window system clipboard behavior is browser-dependent.
- This release preserves existing formatted text, table, cell, drawing and annotation clipboard paths.


TABLE SELECTION DELETE ACTIONS FIX
- Selecting one or more table cells by highlighting words, dragging across cells, using keyboard/mouse selection, or choosing a cell/row/column/table in the table menu now shows Delete cell(s) (Delete table for a full-table selection) and Delete words in the selection actions toolbar.
- Delete words removes only the highlighted characters, or all text within explicitly selected cells. Cell structure, pictures, drawings, cell backgrounds and borders are retained. Delete words stays visible but is disabled for cells with no selected text.
- Delete cell(s) removes the selected cells and their contents after confirmation. Remaining cells in each affected row shift left; a row with no cells left is removed. Delete table removes the whole selected table after confirmation. Cancel leaves all cells unchanged.
- Mouse and touch use the same actions; the selection toolbar wraps and scrolls to keep the controls accessible on narrow screens. Existing Ctrl+C, Ctrl+V, header artwork clipboard and other editor features remain in place.

List alignment update: Bullets and numbers follow centered and right-aligned list text. Existing aligned list items are recognized automatically, and PDF exports position the markers beside the text. Left-aligned lists retain their existing layout.

List color update: List bullets and numbers automatically match the foreground color of their first visible text, including lists with mixed alignments and individually colored items. For a multicolor item, its marker uses the first text color. The marker color is recalculated from the saved text styles when a page opens, and PDF export uses the same rule.

Empty list update: Blank list lines stay editable, but their bullet or number is hidden and they do not use a number. The marker returns automatically when text is entered. Spaces, line breaks and invisible caret placeholders count as empty. PDF exports use the same numbering rule.

Internal notepad links: In Insert link, choose Link to > Notepad page. Select a tab and then the page within it. Page options show their number and header. If you leave Link text blank, the page label is inserted automatically. Click a linked note and click its preview (or Ctrl+Click / Command+Click, or Ctrl+Enter / Command+Enter) to jump to that page in the same notepad. This works offline and uses a saved page identity so deleting an earlier page or reordering tabs does not redirect the link. If the destination itself is deleted, the link reports it as unavailable. Web links remain supported. Internal navigation works inside the notepad, not in standalone PDF exports.

Editing links: Click or tap a linked word to open its preview, then choose Edit link. The current text, destination type, web address or tab and page are filled in automatically. Choose Save changes to update that exact link. Cancel leaves it untouched. If a linked page was deleted, its destination is left unselected for you to choose a replacement. You can also place the caret inside the link and use the Insert link toolbar button. Changing only the destination preserves all text formatting; changing the display text inherits the first text run’s style.

Fast editing and tab switching: regular typing now schedules visual updates together and batches local saves after about 300 ms of inactivity (or about 1.2 seconds during continuous input, subject to browser scheduling). Page HTML is sanitized once per meaningful edit and reused when browsing unchanged tabs. Navigating captures any changed outgoing page before it is replaced; sync, backup and app exits flush the pending save. Automatic GitHub sync waits until editing is idle. All existing editing, link, artwork, page and storage features remain available.


Checkbox list update: Choose Lists and indentation → Checkbox list to create a checklist or convert selected list items. Click or tap a visible square to check or uncheck it; Ctrl/Command+Enter also toggles the task under the caret. Press Enter for another unchecked item; press Enter again on an empty item to leave the list. Like numbered and bulleted lists, empty items hide their markers until text is entered. Squares follow the first text color and alignment. Their checked states are stored in the editable page HTML, including backups, sync and PDF restore.

PDF RULED TEXT ALIGNMENT FIX
- Download page (.pdf) rebuilds the notebook's view-only image and table spacing in the export copy, after pictures have loaded at their actual display size. This stops text following artwork and tables from drifting off the ruled grid.
- Body text, wrapped paragraphs, mixed font sizes, bullets, numbers and checkbox markers are drawn on the same ruled-line baselines, including on later PDF pages. Text highlights and text-anchored ink follow the adjusted export geometry. Headers and table-cell contents retain their own layout.
- This only changes generated PDF appearance; the editor, stored notes, backup/sync format, and embedded editable page data are unchanged. Re-download an existing note to create a PDF with the fix.

PDF TOP MARGIN UPDATE
- Every newly exported PDF sheet has a half-inch (36 pt) top content margin, including continuation pages. The full-width ruled paper background and earlier baseline alignment fix are preserved. Page breaks account for the margin; oversized artwork can still use a taller sheet. No change to saved notes or editor layout.

PDF TOP AND BOTTOM MARGIN UPDATE
- Every exported sheet now reserves at least a half-inch (36 pt) content margin at the top and bottom, including continuation pages and taller sheets used for large artwork. Pagination reduces the writing area so content near a page break moves to the following page instead of crowding the bottom edge. The aligned ruled background continues across the paper, and existing notes and editor layout stay unchanged.
