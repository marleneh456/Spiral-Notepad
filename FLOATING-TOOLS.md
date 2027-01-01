# Independent notebook toolboxes

The existing notebook toolbox has been split into independently movable and resizable tool windows. The notebook controls themselves are the same controls and use the existing editor.

## Laptop or phone

- After opening a notebook page, tap or click **Tools** in the upper-left corner.
- Choose any section to open its toolbox. You can keep multiple windows open at once.
- Drag the top title bar to move a window. Drag the striped lower-right grip to change both its width and height.
- Scroll inside a toolbox if its controls do not fit at the current height.
- Tap the X to hide that window, then reopen it from the Tools menu. Each window remembers its position and size locally.
- **Hide all** closes the floating windows; **Reset positions** returns them to their screen-fitting starting locations. Selecting an already open section also hides it.
- Keyboard users can focus the title bar or resize grip and use arrow keys, with Shift for larger steps.

Text style, text alignment, lists and indentation, tabs, pages, header images/drawings, drawing, insert, synchronization, notepads, file/notes controls, and annotation all have separate windows. An annotation window closes annotation mode when hidden.

Toolbox placement is saved on the current device only. It is not included in notebook data, backups or GitHub sync. The phone's page-by-page loading and Safe Access continue to work. No user notes or images were changed.

## Touch-screen improvements

The drag and resize handles support native touch events as well as pointer events. A contact can move outside the handle; releasing, canceling, or interrupting it clears the drag state so the next contact can start normally. The windows move with frame-coalesced translation, reverse immediately at screen edges, and keep their existing stored positions and sizes. The phone resize grip has a larger touch target. Scrolling within the tools remains available. Automatic device sync waits during an active tool-window gesture.

## Updating

Copy the contents of the Spiral-Notepad folder into the existing GitHub Pages project (keep the original .git folder and website URL). Include floating-tools.js and floating-tools.css. Deploy and refresh on both devices, or append ?v=touch-drag-2 to your usual website URL. Do not clear website data.

## Verification

All modified JavaScript passes syntax checks. Simulated native touch, touch/pointer capture loss, interrupted and restarted gestures, off-handle release, screen-edge reversal, multitouch, resize, and phone-sized pointer interaction and viewport tests passed for all twelve toolboxes, independent open/close, moving and resizing with touch-style pointer events, saved size/position, and Hide all. The existing mobile/desktop storage and speed regression tests passed. A physical iPhone and live deployment were not available for testing.
