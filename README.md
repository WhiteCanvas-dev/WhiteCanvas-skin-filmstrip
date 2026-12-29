**English** | [日本語](README.ja.md)

# Filmstrip

A list skin for videos. Each row shows a video as a strip of frames next to its details, so you can skim what is inside without opening it.

![Videos listed one per row, each with a strip of frames and its details](docs/screenshot.webp)

## What it does

- Lists your videos one per row: the thumbnail and the contact sheet frames on the left, the name and details on the right
- Hover over a frame to play 5 seconds from that point, muted and looping
- Drag the strip sideways (with inertia) or use the arrows at its edges when there are more frames than fit
- Shows the duration, size, resolution, view count, the modified / added / last viewed dates, the folder, the rating, and tags on each row
- Opens a details window with every frame, the full file information, and the information other extensions add
- Uses the same search bar, sort, and filter as the default view

## Controls

| Input | What happens |
|---|---|
| Click a row | Select it |
| Click the name or details | Open the details window |
| <kbd>Ctrl</kbd> + click / <kbd>Space</kbd> | Select several videos (again to deselect). <kbd>Space</kbd> then moves to the next row |
| <kbd>Shift</kbd> + click / <kbd>Shift</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> | Select a range |
| Double-click a frame | Play from that frame (in the app you chose for that file type, or in the viewer) |
| Double-click the thumbnail | Play from the thumbnail position |
| Hover over a frame | Play that part muted (can be turned off) |
| Drag the strip / mouse wheel over it | Slide the frames sideways |
| Drag a frame or the thumbnail to another app | Hand over the video file (pull up or down out of a strip that slides sideways) |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move the selection one row (in the details window, move to the previous / next video) |
| <kbd>PageUp</kbd> <kbd>PageDown</kbd> <kbd>Home</kbd> <kbd>End</kbd> | Move the selection by a page / to the first or last video |
| <kbd>Enter</kbd> | Play the selected video |
| <kbd>I</kbd> | Open or close the details window |
| <kbd>Esc</kbd> | Close the details window / clear the selection (including several videos) |
| Right-click a row | Open the same context menu as the default view ("Open with" on a frame starts from that frame) |

While several videos are selected, the context menu (move, copy, tags, trash and so on) and dragging to another app apply to all of them. The bar at the bottom has "Select all" for the whole list and "Cancel" to clear the selection. Changing the search or the sort order clears the selection.

In the details window, click a frame to start from there with the play button (click it again to go back to the thumbnail position), and double-click a frame to play from it right away. Click the path to show the file in Explorer.

## Frames

The frames are the video's contact sheet, made by the core Video Contact Sheet extension. Videos without a contact sheet show their thumbnail and a "Make frames" button. When several rows on screen have no frames, the "Make frames for visible rows" button at the top makes them all at once. The number of frames follows the contact sheet's own settings (up to 12).

## Settings

Change these under Settings → Skin → Filmstrip.

| Setting | What it controls | Default |
|---|---|---|
| Color theme | Graphite / Midnight / Paper | Graphite |
| Row height | 96–300 px. Taller rows show bigger frames and leave more room for tags | 132 |
| File name position | Right = inside the info column / Above, Below = across the full row width, above or below the frame strip (hover to see the full name). Every row grows by the height of the name | Right |
| Long file names | With the position Above or Below, what to do with a name wider than the row. Cut = one line with "…" / Wrap to 2 lines = up to two lines (the rest is cut with "…"). With Wrap every row grows by two lines | Cut |
| File name font size | 11–24 px | 13.5 |
| Details font size | Size of the text in the details column: length, resolution, view count, dates, path and tags (10 to 18px). Set separately from the file name. A larger size leaves room for fewer tags and dates | 12px |
| Show the thumbnail at the start of the strip | Puts the list thumbnail first in the strip | On |
| Hide the frame at the thumbnail position | Leaves out a frame within 1 second of the thumbnail, so the same picture does not appear twice | On |
| Play when hovering a frame | Plays 5 seconds, muted and looping, from the frame under the pointer | On |
| Show rating | Shows the stars | On |
| Show duration and size | | On |
| Show resolution | Shows the shorter side, such as 1080p | On |
| Show view count | Shows the count next to the duration and resolution, such as "Views: 3". It goes up when you open the video in the viewer | On |
| Show dates | Shows the modified, added, and last viewed dates | On |
| Show folder path | Shows the folder. Long paths are shortened from the start | On |
| Show tags | Shows as many tags as fit, then "+N". Hover over "+N" to see the rest | On |

When you turn some details off, the tags use the space that frees up and wrap onto more lines.

With the file name position set to Below, the name runs across the full row width under the strip:

![Rows with the file name below the frame strip](docs/name-below.webp)

If the file name is above or below the strip and you turn off rating, duration and size, resolution, view count, dates, folder path, and tags, the info column is removed and the frame strip takes the full width.

## Good to know

- Only the rows on screen (and one screen above and below) are loaded, so large libraries stay fast. With 160,000 items the first rows appear in about 0.1 seconds.
- **With very large libraries, the end of the list may become unreachable.** The list is as tall as "number of videos × row height", and the browser cannot draw an element taller than about 33.5 million pixels. That is roughly 350,000 videos at the smallest row height, 250,000 at the default, and 110,000 at the largest (fewer when the file name is above or below the strip, because each row is taller by the height of the name).
- Only videos are listed. Web bookmarks are not included.
- Missing files are shown with a badge that says why. Turn off "Show absent files in grid view" in the settings to leave them out.

## Source

The source is published as a reference for building skins. Start with `manifest.json`, `skin/layout.html`, and `skin/setup/`.
