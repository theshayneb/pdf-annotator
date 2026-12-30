# Changelog

All notable changes to PDF Annotator (formerly Lumen PDF Annotator Mod) are documented here. Entries from 1.0.19 and earlier come from the upstream Lumen PDF Annotator.

## 1.1.9 — 2026-12-29

- The settings page has the same layout as the owner's other plugins: **This device**, **Reading**, **Highlights in notes** and **Advanced**, with the old annotation folder under **More**. Every heading folds, each device remembers which ones you've folded, and **Expand all** and **Collapse all** are at the top. Nothing you've set changes.
- Obsidian's settings search no longer finds these settings, because it only covers pages that Obsidian draws itself, and those can't fold.

## 1.1.8 — 2026-12-29

- **Run background tasks on this device** now stays off on a computer. Obsidian threw away the stored "off", so the switch came back on after a restart. If you had turned it off, turn it off once more.

## 1.1.7 — 2026-12-28

- **The note is yours to edit.** The plugin no longer rewrites anything in a PDF's note (your book note or its own note). It only **adds** highlights that aren't in the note yet, at the end of the Quotes callout or under their color's heading. Lines you edit stay as you wrote them, and lines you delete aren't added back. A highlight deleted from the PDF keeps its line in the note, and later changes to a highlight's note or tags don't change its line.
  - Which highlights a note already has is remembered per note and shared by every device.
  - The plugin's own note is created with every highlight the first time; after that it's treated the same way. Text below its end marker no longer has to stay there to be kept.
  - The `Quotes` property only gets new entries; entries already there are never changed or removed.
  - **Change note layout** now only sets how new highlights are added; it doesn't rewrite the note.
  - The setting is now **Add new highlights to the note automatically**.

## 1.1.6 — 2026-12-17

- **Fixed:** a highlight running over a line break glued the last word of one line to the first word of the next ("pedants andsophisticates"). A space now goes at each line break, except after a hyphen. Highlights made before this keep their text.

## 1.1.5 — 2026-12-17

- **Your book note is found by its `Attachments` property.** A note that links the PDF in `Attachments` is the PDF's note, even when its name differs from the PDF's. Without one, a note named like the PDF is used, as before.
- **Automatic updates go to your book note too.** Before, they kept updating a separate note made by an earlier export until you exported by hand. That separate note is now left alone; you can delete it.
- An automatic update never adds an empty section to a book note.

## 1.1.4 — 2026-12-16

- **Fixed:** the annotation editor covered the tag suggestions, most visibly on phones, so the top suggestions couldn't be tapped. The suggestions now appear above the editor.

## 1.1.3 — 2026-12-16

- **Tag suggestions.** The tag box suggests tags from your vault (and this PDF's annotations) as you type. Pick one with the mouse or with the arrow keys and Enter, and it's filled in, with a comma ready for the next tag.
  - Spaces, `_` and `-` match one another, so typing `friends fam` finds `friends_family`.
  - Tags that start with what you typed come first, then the most used.
  - Tags already in the box aren't suggested again.

## 1.1.2 — 2026-12-16

- **Quotes property, as in ePub Reader.** Highlights saved with the selection toolbar's **Tag** button ("Highlight and add tags") are also listed in the note's `Quotes` property, one `"passage #quote #tags"` entry each, in the same format as ePub Reader.
  - Entries you write there yourself stay where they are.
  - A deleted highlight's entry is removed, and new entries go at the end.
  - The rest of the note's properties are never changed.
  - Highlights tagged later from their editor aren't added, the same as in ePub Reader.

## 1.1.1 — 2026-12-16

- **Exports go into your own book note.** If you already have a note named like the PDF (`Dune.pdf` → `Dune.md`, in any folder), exporting now adds the annotations to that note instead of making a new `Dune.md` in the vault root, as ePub Reader does.
  - **Quotes callout:** they go under the note's "Quotes & References" callout. Lines you wrote there yourself stay.
  - **Headings by color:** they go between two marker lines.
  - The note's properties and the rest of it are never changed.
  - If several notes share the PDF's name, the one linking to the PDF (for example in its Attachments property) is used.
  - Automatic updates then keep that note up to date.
- If an earlier export already made a separate note for the PDF, the next export switches to your book note. A message names the old note so you can delete it; it is no longer updated.

## 1.1.0 — 2026-11-18

**Safe with Obsidian Sync across several devices.** Update every device: see the end of this entry.

- **No more lost annotations between devices.** Obsidian Sync keeps only the newest copy of a JSON file, so a tablet syncing days later could wipe newer highlights (or lose its own). Now each device writes only its own files (`journal.<device>.jsonl` for annotations, `palette.<device>.json` for color names, added colors, heading order and note layout), and everything is merged when read, by when each edit was made. A stale copy can't undo a newer edit, and deleted highlights stay deleted.
- **New setting: Run background tasks on this device** (Settings → This device). It's saved on the device itself, never synced, and is on for desktop and off for phones and tablets by default. Only that device, and only once Sync has been quiet for a minute:
  - compacts each PDF's journals into one snapshot;
  - keeps exported sidecar notes up to date, including for PDFs that aren't open when another device's changes arrive;
  - makes recovery copies;
  - finishes older versions' storage moves.

  Phones and tablets only save what you do. **Export to sidecar** by hand still works on any device.
- **Settings** are saved one at a time, stamped with when they changed, and settings arriving from another device are merged, keeping the latest change of each.
- **Page and zoom** are remembered on each device, no longer in the synced settings file, and nothing is saved while you only read. The PDF hash cache moved out of the vault into each device's own storage. The old `Utilities/PDF Annotator/file-index` folder goes to the trash once no device has written to it for 30 days.
- **Nothing is written just by opening or reading a PDF**, and sidecar notes, snapshots and palette files are rewritten only when their content actually changes.
- **Upgrading keeps everything.** Files written by 1.0.x are still read, and never rewritten or deleted.
- **Every device must update.** A device still on 1.0.x:
  - doesn't see highlights made on updated devices;
  - may still rewrite sidecar notes from its own copy;
  - has its color name changes ignored where an updated device changed the same color.

  Its new highlights and edits are still merged.

## 1.0.48 — 2026-11-15

- The Annotations panel's color chips and Colors button keep their outline-free look in the filter bar shared with ePub Reader (which now looks the same).

## 1.0.47 — 2026-11-15

- **An open PDF picks up changes from your other devices.** When vault sync brings in another device's changes to a PDF's annotations (colors, notes, tags, new or deleted highlights, color names), the open PDF reloads them within a couple of seconds, instead of keeping its old copy and possibly saving it back over the other device's changes. Changes you are making yourself are saved first.
- Highlights saved from **Define** are always blue.

## 1.0.46 — 2026-11-15

- New **Translate** button on the selection toolbar: translates the selection into a language you choose in the result panel (remembered, and shared with ePub Reader). The book button is now **Define**.
- **Close** on the selection toolbars is red and bold. On phones and tablets the colors are one row and the actions a second, with close on the right of both.

## 1.0.45 — 2026-11-15

- **Define or translate** shows its result in the same panel as ePub Reader (a file shared by both plugins): at the top centre of the reader instead of over the selection, with "Looking up…" straight away, any error inside the panel, and **Copy** and **Save as highlight** at the bottom. Escape closes it.

## 1.0.44 — 2026-11-15

- **Highlights only.** The selection toolbar no longer offers underline, dashed, dotted, strikethrough, box or comment styles: tap a color to highlight, as in ePub Reader. Existing marks in those styles keep their look, and their editor has a button to turn them into a plain highlight.

## 1.0.43 — 2026-11-15

- **Annotations panel filters match ePub Reader's**, using a filter bar shared by both plugins: search, color chips with counts and your color names (and a **Colors** button for the Highlight colors window), then **tag** (new), **section** (new: the PDF's top-level table-of-contents headings, when it has one), notes (with or without, or page notes only), **date** (new: today, last 7 or 30 days) and sort (reading order, newest, oldest, by color). The All / Highlights / Notes tabs are folded into the notes menu.

## 1.0.42 — 2026-11-15

- **Selection toolbar matches ePub Reader's**, in the same order: styles (the one you pick is remembered), then colors (tap one to mark the text in it straight away), then **tag** and **note** (new: mark in the color you used last, then put the cursor in the tags or note field), copy, define or translate, and **close** (new). Before, you picked a color and then tapped a style. On phones the action buttons get their own row.

## 1.0.41 — 2026-11-15

- The palette, color names, added colors and the **Highlight colors** window now come from a file shared with ePub Reader (`highlight-colors.ts`), so both plugins offer the same colors and the same window. Nothing changes for your PDFs: the colors, names and added colors you have stay as they are.

## 1.0.40 — 2026-11-15

- **Note layout per PDF.** The first time you export a PDF's sidecar, choose its layout: **Headings by color** (as before) or the **Quotes callout** used by ePub Reader (`> > > [!quotenew] Quotes & References`, one line per highlight in reading order: `> > - passage #quote #tags *-- note* *([p. 14](link))*`). The choice is saved per PDF; change it with the new command **Change note layout for this PDF**. Existing sidecars keep the layout they already have.
- The layout and heading-order windows are shared with ePub Reader, so both plugins ask the same way and write the same Markdown.
- Removed the **Sidecar note grouping** setting (by color / by page); the per-PDF layout replaces it.

## 1.0.39 — 2026-11-15

- Fixed toolbar icons shrinking to dots on Android tablets (and anywhere Obsidian adds padding to buttons): plugin buttons no longer take that padding and their icons can't be squeezed. Toolbar icons on touch screens are also a little bigger (20px).

## 1.0.38 — 2026-10-28

- Area pictures now follow Obsidian's **Default location for new attachments** setting, relative to the PDF's sidecar note (or the PDF itself before it has a sidecar), instead of always going to `Attachments/`.
- Pictures are found by file name wherever they are, so moving them in the vault no longer breaks them; the sidecar embeds them as `![[pdf-area-….png]]`.

## 1.0.37 — 2026-10-28

- The "has changed since it was annotated" message now says when the PDF file was last modified, to help find what changed it.

## 1.0.36 — 2026-10-28

- An existing sidecar note can be moved to a new version of its PDF: put the new PDF first in the note's `Related` property (the old one can stay after it). The note keeps its name, so links to it keep working.
- Rewriting a sidecar now keeps its properties (extra `Related` links, tags, aliases, anything you added) instead of replacing them.
- Sidecars are also found through links in their properties even when Obsidian's link index leaves those out.

## 1.0.35 — 2026-10-28

- When a PDF opens with no annotations but the same file had annotations before under different contents (it was replaced, re-downloaded, or damaged by a sync), a message now says so and how to get them back, instead of the panel just looking empty.

## 1.0.34 — 2026-10-28

- If a PDF or its annotations can't be loaded, a message now says what went wrong instead of leaving a blank page and an empty Annotations panel. Annotations are never written when they failed to load.
- The **Open sidecar note** button now also updates on desktop when the sidecar note is created, moved or deleted.

## 1.0.33 — 2026-10-28

- The Annotations panel shows an **Open sidecar note** button next to the export button once the PDF has a sidecar note. It opens the note, or switches to it if it's already open, and appears or disappears as the note is created, moved or deleted.

## 1.0.32 — 2026-10-28

- New command **Copy annotations from another version of this PDF**. Pick an earlier annotated version; text highlights are matched again by their wording (ignoring spacing and case, nearest to their old page), areas and page notes keep their place, area pictures are retaken, and color names, added colors and heading order are carried over. Highlights that can't be found become page notes tagged `#unmatched` holding the old text and note. Copying twice adds no duplicates; the old version is untouched.

## 1.0.31 — 2026-10-19

- Fixed sidecar notes not updating (automatically or on export) when Obsidian had shortened the `Related` link to just the PDF's name, when the note had been moved out of the vault root, or when the `%% lumen-sidecar-end %%` line had been deleted. The plugin now finds the sidecar through the notes that link to the PDF and resolves the link the way Obsidian does.
- If an automatic sidecar update fails, a message now says why instead of failing silently.

## 1.0.30 — 2026-10-19

- Exported sidecar notes now update automatically after each annotation change, on by default (**Keep exported sidecar notes up to date**). Only PDFs whose sidecar you have exported are updated, so no new notes appear on their own, and the heading order you chose is kept.

## 1.0.29 — 2026-10-19

- Area pictures are saved in the vault's `Attachments/` folder as `pdf-area-<id>.png`. Pictures saved by 1.0.27–1.0.28 in `Utilities/PDF Annotator/images/` are moved there once when the plugin loads (links to them are updated), and the old folder is removed when empty.

## 1.0.28 — 2026-10-19

- Areas can span pages: drag past the bottom of a page and the box continues onto the following pages (the view scrolls when you hold near the top or bottom edge). Each page shows its part, they act as one annotation, and the picture stacks the parts top to bottom into one image.

## 1.0.27 — 2026-10-19

- **Area annotations.** The new **Capture an area** toolbar button (and command) lets you drag a box around an image, chart or table. It gets a color, note and tags like a highlight. A picture of the area is saved to `Utilities/PDF Annotator/images/` and embedded in the sidecar note in place of the highlighted text; the Annotations panel and editor show the picture too. Text inside the area is kept for search. Deleting an area moves its picture to the trash.

## 1.0.26 — 2026-10-18

- The sidecar no longer repeats the PDF link (and the rule under it) at the top of the note, since the `Related` property already links the PDF. The note starts with the first heading.

## 1.0.25 — 2026-10-18

- The sidecar note's frontmatter property is now `Related`, holding a link to the PDF (`Related: "[[Papers/Smith 2024.pdf|Smith 2024.pdf]]"`) instead of `lumen-pdf: "<path>"`. Existing sidecars are still recognized and switch over on their next export. A note is only treated as a sidecar when it also has the `%% lumen-sidecar-end %%` line, so other notes with a `Related` property are never overwritten.

## 1.0.24 — 2026-10-15

- Added **Define or translate** to the selection palette, the same lookup as Omni Book Reader Mod: English words get dictionary definitions, other languages are translated into English. The result can be copied or saved as a highlight whose note is the definition (tagged `#definition` or `#translation`). Lookups go online only when you tap the button.

## 1.0.23 — 2026-10-12

- Plugin data moved from `Dashboard/` to `Utilities/PDF Annotator/` (bundles, file index, exports, recovered PDFs). The move happens once, automatically, when the plugin loads. Anything that already exists at the destination is left alone, and the old `Dashboard/` folder is removed only if nothing else is in it.

## 1.0.22 — 2026-10-10

- Tidied messages and the "Open current PDF in the annotator" command so they don't repeat the plugin name.

## 1.0.21 — 2026-10-10

- Renamed the plugin to **PDF Annotator**. The plugin ID (`lumen-pdf-annotator-mod`), settings, and stored annotations are unchanged, so existing installs (including BRAT) update in place.

## Mod 1.0.20 — 2026-10-07

- Add highlight colors per PDF: the **Color names** window (now titled "Highlight colors") can add up to 12 extra colors from light-page-friendly presets or any hex value (color picker or typed). Added colors appear in the selection palette, the editor, the color filter, and the sidecar. They can be renamed, changed (existing highlights in that color follow), or removed (existing highlights keep their color).

## Mod 1.0.19 — 2026-10-07

- A highlight across a page break is now one annotation: one card in the panel with a page range header (e.g. "p. 4–5"), one entry in the sidecar, and one editor for its note and tags. Highlights split by earlier versions are joined automatically when the PDF opens (keeping any note or tags).
- Exports no longer repeat the same text for each page of a multi-page annotation.

## Mod 1.0.18 — 2026-10-07

- Fixed highlights that cross a page break covering both entire pages. The selection's boxes now come only from the selected text, not from the page layers the selection passes over. Existing highlights with whole-page boxes are cleaned up when they load.

## Mod 1.0.17 — 2026-10-07

- After a manual sidecar export, the sidecar note opens in a new tab (or its existing tab is brought forward). Automatic updates don't open it.

## Mod 1.0.16 — 2026-10-07

- Sidecar notes are italic: `- ["] *note*`.

## Mod 1.0.15 — 2026-10-07

- Exporting a color-grouped sidecar now opens **Order sidecar headings**, where you can move each color heading up or down before exporting. The order is saved per PDF (in its bundle) and used for automatic sidecar updates; **Default order** restores "important" first, then named colors alphabetically, then the palette.

## Mod 1.0.14 — 2026-10-07

- Sidecar tags always go on the highlight line (before the page link), whether or not there is a note.

## Mod 1.0.13 — 2026-10-07

- Sidecar color headings are shown in their highlight color.
- Notes are written as a nested `- ["] note` item under their highlight instead of inline; tags go on the note when there is one. Page references read `pg. 3`.
- A color named "important" (any capitalization) is always listed first, in the sidecar and in the panel's **Color** sort.

## Mod 1.0.12 — 2026-10-06

- Annotation cards show the highlighted text first, styled the same whether or not there is a note; the note follows below in regular weight.
- The annotations panel opens automatically when a PDF opens (except on phones). Turn this off with **Open the annotations panel automatically** in settings.

## Mod 1.0.11 — 2026-10-06

- New sidecar entry format: one bullet per annotation, `- highlighted text *-- note* #tags *(p. 3)*`, where the page reference links to the annotation in the PDF. The note part appears only when there is a note. Multi-line text and notes are joined into one line.

## Mod 1.0.10 — 2026-10-06

- Fixed tags being wiped: when the inspector's editor and the floating editor were both open on one annotation, typing a note in one saved its stale (often empty) tags over the tags entered in the other. Each field now saves on its own.
- Inspector cards show an annotation's tags.
- Sidecar: no blank lines between the highlighted text, the annotation bullet, and the **Open in PDF** link.

## Mod 1.0.9 — 2026-10-06

- Sidecar tags are back: they're written at the end of the annotation bullet when there is one, otherwise at the end of the highlighted text. Spaces in tags become hyphens (`#to-read`) so Obsidian recognizes them.
- The sidecar's **Open in PDF** link is now a nested quote: `> > [Open in PDF](…)`.

## Mod 1.0.8 — 2026-10-06

- New sidecar layout: a link to the PDF, a rule, then a `#` heading per color (or page) with `> Page N: quote`, a `*` bullet for the annotation when there is one, and an **Open in PDF** link. Tags, the title, and the color key are no longer written.
- Sidecar frontmatter is now a single property, `lumen-pdf: "<pdf path>"`. Sidecars written by earlier versions are still recognised and rewritten in the new format.
- New **Interface theme** setting, Dark by default: the toolbar, panels, and editors are dark while PDF pages keep the PDF theme (Light by default). Choose **Match PDF theme** for the previous behavior.
- "Colour" is now spelled "Color" throughout the interface.

## Mod 1.0.7 — 2026-10-05

- Made colour naming easier to find: a labelled **Colour names** button now sits in the All / Highlights / Notes row. Right-clicking (or long-pressing) a colour chip opens the same window, and so does the **Name highlight colours for this PDF** command.

## Mod 1.0.6 — 2026-10-05

- Per-PDF colour names: use the tag button next to the colour chips to name each highlight colour (e.g. yellow → "friends") for the open PDF only. Names are stored with that PDF's annotations, appear on colour chips and cards, sort first under **Colour** sort, and are used in sidecar headings with a colour key. Other PDFs keep their own names, or the defaults.

## Mod 1.0.5 — 2026-10-05

- Plugin storage moved from `.lumen-pdf-mod/` to `Dashboard/` (annotation bundles, file index, exports, and recovered PDFs). Each PDF's annotations are copied from `.lumen-pdf-mod/` (or the original plugin's `.lumen-pdf/`) the first time it is opened. The old folder is never modified, so it can be deleted once every annotated PDF has been opened. PDFs not yet reopened can still be exported, and their recovery copies can still be restored, from the old folder.

## Mod 1.0.4 — 2026-10-05

- Sidecar notes are now saved in the vault root (`Smith 2024.md`) instead of beside the PDF. If that name is taken by your own note or by another PDF's sidecar, `Smith 2024 2.md`, `3`, … is used instead. Sidecars now record their PDF in a `lumen-pdf-path` property. Sidecars written beside PDFs by earlier versions are left where they are.

## Mod 1.0.3 — 2026-10-05

- Fixed the annotation inspector's scrollbar jumping back to the top while scrolling.

## Mod 1.0.2 — 2026-10-05

- The annotation inspector now sorts by page by default.
- Fixed unreadable annotation and search cards on hover with themes whose hover colour is near-white; cards now tint their own background instead.

## Mod 1.0.1 — 2026-10-05

- Releases are now published automatically: every push to `main` builds the plugin and creates (or updates) the GitHub release and tag for the version in `manifest.json`, so BRAT can install and update it.

## Mod 1.0.0 — 2026-10-05

- Forked as a separate plugin, **Lumen PDF Annotator Mod** (`lumen-pdf-annotator-mod`). It has its own storage (`.lumen-pdf-mod/`), view type, link scheme (`obsidian://lumen-pdf-mod`), and CSS namespace, so it can't collide with the original. When the fork first opens a PDF, it copies that PDF's existing annotations from the original plugin's storage. It never writes to the original's storage.
- Annotation inspector: the colour filter now shows a chip with a count for each colour, including imported colours. Click a chip again to clear the filter. Added a **Colour** sort option, and cards now show their colour name.
- Sidecar Markdown export: writes `<PDF name>.md` next to the PDF from the inspector button or the **Export annotations to sidecar Markdown note** command. You can group it by page or by colour, and optionally keep it updated automatically. The export never overwrites notes it didn't create, and it keeps text written below its end marker.

## 1.0.19 — 2026-09-25

- Improved PDF outline heading validation so body mentions, printed contents rows, running headers, and text from separate columns are less likely to be mistaken for the heading itself.
- Matched full headings more reliably across wrapped lines, ligatures, and accented text while keeping the PDF's original bookmark titles and hierarchy.
- Kept the table of contents hidden for PDFs without navigable bookmarks and preserved the original bookmark destination when a nearby heading cannot be confirmed.

## 1.0.16 — 2026-09-22

- Wrapped long table-of-contents headings while reserving their page-number column.
- Removed the table-of-contents hover tooltips while keeping its search, close control, and heading rows accessible.
- Restored the saved PDF page only after its reader is ready and visible, including cold starts that open another note in a new tab. Reader-position and settings writes now share a serialized, merged save path so one cannot erase the other.

## 1.0.15 — 2026-09-21

- Added a floating, searchable table of contents for PDFs that provide an outline, with source hierarchy indentation and muted physical page numbers that match the editor toolbar.
- Resolved direct and named PDF destinations to their exact page and within-page coordinates, including XYZ, FitH, FitV, and FitR destinations.
- Corrected stale outline destinations by checking for the exact heading on the declared page and a bounded nearby range; navigation keeps the target page in view and falls back to the PDF destination when no exact heading is found.
- Kept the outline button hidden for PDFs without a navigable outline and made search, outline, and annotation panels coordinate cleanly on desktop and mobile.
- Replaced the three theme buttons with one compact current-theme icon and a Light, Sepia, and Dark menu.
- Deferred outline loading until the reader is ready, with cached page resolution, bounded concurrency, cooperative yielding, and deferred row rendering for large outlines.

## 1.0.12 — 2026-09-02

- Enabled installation on iOS and Android without changing the established desktop reader path.
- Added phone and tablet layouts with fit-to-width startup, safe-area-aware toolbars and bottom sheets, keyboard-aware annotation editing, native touch selection capture, and long-press annotation menus.
- Kept mobile and desktop page/zoom state separate so synchronized plugin data cannot transfer a phone scale into a desktop reader.
- Added mobile-specific canvas, search-cache, inspector-overscan, dense-mark, and near-page limits, plus background render cancellation and journal flushing.
- Added PDF.js-managed mobile worker startup with its built-in loopback fallback for WebViews that reject direct worker creation.
- Kept search, annotation panels, and the individual editor above the mobile keyboard using Obsidian's native keyboard metrics with visual-viewport and conservative fallbacks, without re-fitting or re-rendering the PDF during keyboard animation.
- Kept the PDF reader visible behind keyboard-focused panels on Android WebViews that resize the Obsidian leaf, avoiding the large black region beneath Find in PDF and the annotation inspector.
- Replaced the ambiguous mobile theme dots with labelled Light, Sepia, and Dark controls.

## 1.0.11 — 2026-08-29

- Repaired release packaging with a valid dependency lockfile so automated reviews can resolve the existing TypeScript and Obsidian dependencies correctly.
- Restored GitHub provenance attestations for the JavaScript and CSS release assets.
- Made no source-code, stylesheet, feature, appearance, storage, or performance changes from 1.0.10.

## 1.0.10 — 2026-08-29

- Replaced stylesheet priority flags with scoped, higher-specificity equivalents while preserving every existing visual value and interaction state.
- Removed the final source-code review warning without changing the bounded PDF search-cache eviction behavior.
- Kept PDF.js network and base64 capabilities intact because stripping them could break valid documents; Lumen continues to load PDF bytes locally with auto-fetch and worker fetch disabled.

## 1.0.9 — 2026-08-28

- Added official ESLint tooling, PDF.js declarations, safer data normalization, and typed view-state restoration while preserving the existing runtime behavior and UI.
- Added declarative settings definitions for Obsidian settings search without changing the four existing settings, controls, or their appearance.
- Limited future release artifacts to `main.js`, `manifest.json`, and `styles.css`, with GitHub provenance attestations for the JavaScript and CSS artifacts.
- Made no runtime feature, performance architecture, or CSS changes in this review release.

## 1.0.8 — 2026-08-25

- Added an opaque, content-sized selected-text preview beneath the floating extension confirmation; only its text is muted, and long quotes wrap and grow vertically within a bounded surface.
- Supplied PDF.js's required text-layer scale factor so caret hit-testing, quote extraction, selection geometry, and extension previews remain aligned across zoom levels.
- Replaced proportional-character estimates with exact rendered text-range geometry for Find in PDF marks on visible pages, keeping the lightweight whole-document index for large-file performance.
- Centred short extension-preview surfaces beneath their confirmation controls while preserving content-sized growth for longer selections.
- Preserved narrow and zero-width PDF.js glyph-boundary rectangles when capturing selections, then safely coalesced adjacent fragments so punctuation remains part of the visible mark.
- Retained the page and zoom restoration introduced in 1.0.7 while correcting release metadata for both versions.

## 1.0.7 — 2026-08-25

- Remembered the last page and zoom level for each PDF and restored them when the document reopens.

## 1.0.6 — 2026-08-24

- Paused new page rendering during active scrolling and cancelled stale canvas and text-layer work as soon as a page leaves the render window.
- Replaced the FIFO page renderer with a direction-aware, visible-page-priority queue limited to one canvas job at a time.
- Added a low-resolution preview after scrolling settles, followed by an idle high-detail canvas and selectable text layer without replacing a ready canvas prematurely.
- Yielded PDF.js render continuations to animation frames so long page paints do not monopolize the interface thread.
- Reduced dense-mark DOM pressure, paced dense canvas overlays during scrolling, and delegated annotation pointer events from one page-container listener.
- Released canvas backing stores and PDF page resources during unmount, zoom, and teardown.
- Verified rapid forward and reverse scrolling in Obsidian with a synthetic 3,000-page PDF: no sampled frame exceeded 34 ms, with a worst sampled gap of 33 ms.

## 1.0.5 — 2026-08-24

- Removed the automatic vault-wide legacy-note scan from PDF open; legacy import is now an explicit command.
- Replaced eager per-page canvases, text layers, annotation layers, and listeners with batched lightweight page shells and delegated events.
- Limited normal viewport rendering to two concurrent page mounts and fixed off-screen teardown so canvases, PDF page proxies, text layers, render tasks, and hit indexes are actually released.
- Added a direct windowed recency index for the default annotation inspector, keeping visible-card lookup within a frame at 250,000 annotations.
- Added bounded least-recently-used PDF search text caching and cleanup of non-visible page resources.
- Added stable file metadata caching so unchanged PDFs are not re-hashed on every open.
- Made full PDF recovery copies optional, disabled them by default, and moved enabled copies off the document-open critical path.
- Replaced automatic close-time Markdown snapshot rebuilds with bounded journal flushes and faster compact JSON checkpoints.
- Added fallback from corrupt compact snapshots through the previous snapshot and legacy Markdown recovery data.
- Removed per-page zoom layout animations that scaled poorly with documents containing thousands of pages.
- Fixed the expanded inspector detail remaining open after its annotation was deleted.
- Verified the production bundle with a synthetic 3,000-page PDF, rare-match full-document search, rapid distant-page navigation, and 100,000/250,000-annotation workloads.

## 1.0.0 — 2026-08-23

- Initial public release.
- Added near-viewport PDF rendering with bounded canvas memory.
- Added direct page navigation, compact zoom controls, and light, sepia, and dark themes.
- Kept the selected PDF theme across Obsidian restarts and preserved the vault accent colour on plugin buttons across every PDF theme.
- Added cancellable contextual full-PDF search.
- Added highlight, underline, dashed underline, dotted underline, strike-through, box, comment, colour, note, tag, copy, and delete workflows.
- Changed the selection palette so colour and mark type can be chosen independently before an explicit Apply or Apply-and-note action; colour swatches remain visible on hover.
- Added exact on-page highlighting for PDF search matches, with a stronger marker for the opened result.
- Added right-click Markdown links that reopen and reveal an exact saved highlight.
- Added post-creation annotation extension on the same page or across PDF pages, stored as page-indexed segments under one logical annotation.
- Added click-to-place page notes and persistent PDF themes.
- Added a virtualized annotation inspector and individual annotation editor.
- Added inspector colour filters and newest, oldest, or page ordering.
- Added indexed annotation search, mutation-order sorting, dense-page canvas fallback, spatial mark hit-testing, and cooperatively yielded restore/journal/checkpoint work for six-figure workloads.
- Added local SHA-256 document bundles with Markdown snapshots, a recovery copy, an append-only journal, export, verification, restore, and compatible legacy import.
