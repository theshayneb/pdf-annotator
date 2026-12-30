# PDF Annotator

> **This is a fork of [Lumen PDF Annotator](https://github.com/BenGutteridge1/lumen-pdf-annotator) by Ben Gutteridge.** It is a separate plugin with its own plugin ID (`lumen-pdf-annotator-mod`), settings, storage folder (`Utilities/PDF Annotator/`), view type, and link scheme (`obsidian://lumen-pdf-mod`), so it does not share or modify the original plugin's data. Disable the original before enabling this one, since only one plugin can be the default PDF viewer.
>
> The first time this fork opens a PDF, it copies that PDF's annotations from the original plugin's `.lumen-pdf/` storage if any exist. It reads that folder but never writes to it. Annotations saved by versions 1.0.0–1.0.4 of this fork in `.lumen-pdf-mod/` are copied into `Utilities/PDF Annotator/` the same way, and data from the `Dashboard/` folder used by versions 1.0.5–1.0.22 is moved there automatically.
>
> **Added in this fork:**
>
> - **View annotations by color.** The inspector's color row shows a chip for each highlight color with a count. Click a chip to show only that color, and click it again to show all colors. The sort menu also has a **Color** option that groups cards by color (palette order, then page). Each card shows its color name.
> - **Name highlight colors per PDF.** Click **Color names** in the Annotations panel (or right-click a color chip, or run **Name highlight colors for this PDF**) to give each color a name for the open PDF, such as yellow → "friends". The names appear on the color chips and cards, sort first under **Color** sort, and are used as that PDF's sidecar headings (shown in the highlight color). A color named "important" always comes first. They're stored with that PDF's annotations, so another PDF can use different names for the same colors.
> - **Add highlight colors per PDF.** In the same window you can add up to 12 extra colors, either from presets that read well on light pages or any hex value (color picker or typed). Added colors show up everywhere the built-in five do, can be named, changed (highlights in that color follow), or removed (existing highlights keep their color).
> - **Sidecar Markdown export.** Choose the file-download icon in the inspector header, or run **Export annotations to sidecar Markdown note**, to write `<PDF name>.md` in the root of your vault. For example, `Papers/Smith 2024.pdf` → `Smith 2024.md`. If that name is already taken by another note or by a different PDF's sidecar, the sidecar is saved as `Smith 2024 2.md` (then `3`, and so on). Once a PDF has a sidecar, an **Open sidecar note** button (page icon) appears next to the export button and opens it (or switches to its tab). The first time you export a PDF, a window asks which **note layout** it uses: **Headings by color** (shown below) or the **Quotes callout** that ePub Reader uses (`> > > [!quotenew] Quotes & References`, one `> > - passage #quote #tags *-- note* *([p. 14](link))*` line per highlight, in reading order). The choice is remembered for that PDF; switch it any time with **Change note layout for this PDF** (it applies to highlights added from then on). With headings by color, a window lets you put the color headings in any order; that order is saved for the PDF and reused for automatic updates. **The note is yours to edit.** After the note is made, the plugin only ever **adds** highlights that aren't in it yet; it never changes, moves or removes anything already there. A highlight you delete from the note isn't added back, and changing a highlight in the PDF later doesn't change its line in the note. New highlights are added automatically a moment after you make them (turn this off under **Add new highlights to the note automatically**), or when you export again. PDFs you have never exported get no sidecar.
>
> - **Your own book note.** If you already have a note for the PDF, exporting adds the annotations **to that note** instead of making a new one, as ePub Reader does. With the quotes callout, they go under the note's `> > > [!quotenew] Quotes & References` callout (added at the end of the note if it has none). New highlights go at the end of the callout's list. With headings by color, they go under their color's heading between `%% PDF Annotator highlights: start %%` and `%% PDF Annotator highlights: end … %%`. Nothing already in the note is changed. Your note for the PDF is the one that links it in its `Attachments` property, whatever the note is called; without one, a note named like the PDF (`Dune.pdf` → `Dune.md`, in any folder). New highlights are added to that note too, and a separate note the plugin made earlier is no longer updated (you can delete it).
>
> - **Quotes property.** As in ePub Reader, highlights you save with the selection toolbar's **Tag** button ("Highlight and add tags") are also listed in the note's `Quotes` property, one `"passage #quote #tags"` entry each. New entries go at the end; entries already there are never changed or removed.
> - **Tag suggestions.** The tag box suggests tags already in your vault as you type; `friends fam` finds `friends_family`.
>
> Without a book note, the plugin's own sidecar looks like this:
>
>   ```markdown
>   ---
>   Related: "[[Papers/Smith 2024.pdf|Smith 2024.pdf]]"
>   ---
>
>   %% PDF Annotator highlights: start %%
>
>   # <span style="color: #ffd12d">friends</span>
>
>   - the highlighted text #tag *([pg. 3](obsidian://lumen-pdf-mod?…))*
>   	- ["] *your annotation, if there is one*
>   - another highlight #tag *([pg. 5](obsidian://lumen-pdf-mod?…))*
>   %% PDF Annotator highlights: end (new highlights are added above this line) %%
>
>   %% lumen-sidecar-end: … %%
>   ```
>
>   `Related` is the only frontmatter property it adds: a link to the PDF the note belongs to. The plugin only adds to a note that has this link to the same PDF *and* the `%% lumen-sidecar-end … %%` line, so your own notes are never touched. The **first** link in `Related` decides which PDF the note belongs to, so to move an existing sidecar to a new version of the PDF, put the new PDF first in its `Related` list. Everything in the sidecar is yours to edit.
> - **Dark interface by default.** The toolbar, panels, and editors use a dark theme while PDF pages stay light. Change it under **Settings → Reading → Interface theme** (Dark, Light, or Match PDF theme).

Read, search, highlight, and annotate PDFs inside Obsidian with a calm interface designed to stay out of the document's way.

![Lumen PDF Annotator showing its compact floating toolbar](assets/lumen-reader.jpeg)

Lumen is a PDF reader for research-heavy vaults on desktop, phone, and tablet. It combines document themes, contextual full-PDF search, fast text markup, searchable notes, and local recovery files without modifying the source PDF or sending its contents anywhere.

## What it feels like

- A compact floating toolbar with direct page entry, nearby previous/next controls, zoom, search, annotations, and light/sepia/dark themes.
- An immediate selection palette—no hover step—where choosing a colour prepares the mark and choosing its type applies it. Seven mark types are included: highlight, underline, dashed underline, dotted underline, strike-through, box, and comment.
- A searchable table of contents appears only when the PDF provides an outline, preserves nested hierarchy, shows muted physical page numbers, and opens exact within-page destinations. The current heading is marked with a slim accent line and centered in the list when you open it, where scrolling permits.
- A floating PDF search that shows long, left-aligned excerpts so results make sense before you open them.
- A virtualized annotation inspector with bright colour edges, readable quotes, notes, and one-click navigation.
- A full editor for each saved mark, including colour, style, note, tags, copy, and delete.
- Right-click any saved highlight on desktop—or long-press it on mobile—to copy a Markdown link that opens its PDF, page, and exact annotation from another note.
- Extend an existing text annotation from its editor; an opaque, content-sized preview with muted text shows the exact pending quote before confirmation, and additional selections can be on the same page, a different page, or span a page boundary while remaining one logical annotation.
- Click-to-place page notes, readable exports, checksum verification, and recovery from the local PDF backup.

| Contextual PDF search | Individual annotation editor |
| --- | --- |
| ![Search results with page numbers and surrounding text](assets/lumen-pdf-search.jpeg) | ![Expanded annotation editor with colours, styles, note, and tags](assets/lumen-annotation-editor.jpeg) |

![The virtualized annotation inspector keeps readable cards beside the page](assets/lumen-annotation-inspector.jpeg)

![The compact selection palette appears as soon as text is selected](assets/lumen-selection-toolbar.jpeg)

The screenshots show the running plugin in Obsidian using an original demo document created for this repository.

## Performance by construction

Lumen was built around large documents and dense annotation sets rather than optimized after the fact.

- Only pages near the viewport receive a canvas and selectable text layer; distant pages remain lightweight shells. Active scrolling cancels stale work and pauses new page paints. Once motion settles, a direction-aware single-page queue produces a quick preview, then upgrades the visible page to full detail and selectable text while idle. Leaving the render window releases the canvas backing store, text layer, PDF page proxy, and task references.
- Canvas rendering is capped at 12 million pixels to avoid runaway memory use at extreme zoom levels.
- Annotation lookups use ID and page indexes, so drawing a page does not scan the entire collection.
- Pages with unusually dense markup switch to one bounded canvas overlay with a spatial click index instead of creating thousands of DOM nodes.
- The inspector mounts only the visible card window plus overscan. Its default newest/oldest views request that window directly from a recency index instead of rebuilding the full logical collection after every edit.
- Full-document search yields to Obsidian every six pages, can be cancelled, bounds retained results and mounted cards, and uses a bounded least-recently-used page-text cache.
- Selection capture and current-page tracking use page-range/binary lookup rather than walking every page, while hidden search and inspector panels release their result DOM.
- PDF outlines load after the reader is ready; named destinations and page references are cached, resolved with bounded concurrency, and yielded in batches so even unusually large outlines do not monopolize the UI thread.
- Snapshot restore, annotation journals, and compact checkpoint serialization yield in bounded batches so six-figure loads and saves do not monopolize the UI thread. Closing or switching a PDF flushes only recent journal changes rather than rebuilding the entire snapshot.
- Stable PDF metadata caches the content hash so unchanged large files are not re-hashed on every open. Optional recovery copies run in the background and are disabled by default to avoid cloud-vault sync pressure.
- Each open PDF receives its own bundled, version-matched PDF.js worker.
- Mobile keeps the same single-page render queue and virtualized annotation architecture, while using a fit-to-width starting scale, a smaller near-page render window, a 6-million-pixel canvas ceiling, earlier dense-mark canvas promotion, and bounded 8-million-character search cache. Backgrounding the app cancels unfinished page work, flushes recent annotation journal entries, and resumes visible-page detail after return.

A private synthetic benchmark used during 1.0.5 development inserted and search-indexed 100,000 annotations across 1,000 pages in 209.77 ms, traversed every page bucket in 12.80 ms, and searched all annotations in 18.13 ms on the development machine. A separate extreme run indexed 250,000 annotations across 2,000 pages in 576.63 ms, applied 10,000 edits in 72.80 ms, fetched a 12-card inspector window from the middle of the collection in 6.99 ms, traversed all page buckets in 34.76 ms, filtered the full collection in 60.07 ms, and sorted it in 10.76 ms. Those figures describe the in-memory index. A 100,000-record storage run restored the compact snapshot in 550.01 ms while returning to the host between 1,000-record batches, then produced a 28.24 MB compact checkpoint in 252.40 ms.

The production bundle was also exercised inside Obsidian 1.13.7 with a synthetic 3,000-page PDF. Rapid forward scrolling and a separate forward/reverse run each recorded zero sampled frame gaps above 34 ms; the worst sampled gap was 33 ms. The first page painted in under a second; jumps to pages 1,500 and 3,000 returned to 0% idle CPU; twelve rapid distant-page jumps completed in 3.77 seconds; and the process settled between roughly 62 MB and 84 MB resident memory instead of growing with every visited page. A rare full-document search reached and highlighted its only match on page 3,000 while yielding control throughout. Results vary by machine and document, but the numbers make the intended scale concrete.

## Local, recoverable storage

The source PDF is never edited. Lumen hashes its bytes with SHA-256 and stores a recoverable bundle in your vault:

```text
Utilities/PDF Annotator/
  bundles/
    sha256/
      <document-hash>/
        manifest.json
        journal.<device>.jsonl          # each device's own changes
        palette.<device>.json           # each device's color names, added colors, heading order, layout
        annotations.snapshot.v2.json    # compacted by the device that runs background tasks
        annotations.snapshot.json       # older versions' files, still read, never rewritten
        annotations.journal.jsonl
        document.pdf  # only when automatic recovery copies are enabled
```

### Several devices with Obsidian Sync

Obsidian Sync keeps only the newest copy of a JSON file, so no file here is shared by two devices: each device appends only to its own `journal.<device>.jsonl` and `palette.<device>.json`. Reading merges every device's files by **when each edit was made**, not when the file arrived, so a phone or tablet that was offline for days can't undo newer edits from another device. Deleted highlights are remembered, so an old copy can't bring them back.

**Run background tasks on this device** (Settings → This device; saved on the device, never synced) is on for desktop and off for phones and tablets by default. Only that device, and only once Sync has gone quiet, compacts each PDF's journals into its snapshot, rewrites exported sidecar notes after changes from any device arrive (including for PDFs that aren't open), makes recovery copies, and tidies up after older versions. Phones and tablets only save what you do; exporting a sidecar by hand still works there. Each PDF's page and zoom, and the PDF hash cache, are kept on each device, never in the vault. Opening and reading a PDF writes nothing.

Settings are saved one at a time with when each was changed, and settings arriving from another device are merged, setting by setting, keeping the latest.

Existing Markdown snapshots remain supported as migration and corruption fallbacks. Because identity comes from PDF content, annotations remain associated when the original file is renamed or moved.

Everything stays in the vault: no account, telemetry, remote processing, CDN scripts, or dynamic code loading.

## Install

### Obsidian Community Plugins

Once Lumen is accepted into the community directory:

1. Open **Settings → Community plugins → Browse**.
2. Search for **Lumen PDF Annotator**.
3. Select **Install**, then **Enable**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release.
2. Create `<your-vault>/.obsidian/plugins/lumen-pdf-annotator-mod/`.
3. Place all three files in that folder.
4. Reload Obsidian, then enable **PDF Annotator** under Community plugins.

Lumen supports Obsidian 1.13.7 or newer on desktop, iOS, and Android.

## Use

Open any PDF after enabling Lumen. The PDF search and table of contents begin closed every time a document opens; the annotation inspector opens automatically (except on phones) unless you turn that off in settings. When the PDF supplies a navigable outline, the toolbar shows a table-of-contents icon; its floating panel filters heading titles, preserves the PDF hierarchy, wraps long headings beside their page numbers, marks the current heading, and jumps to the heading's exact destination. Opening the panel brings the current heading into the middle of the list unless it is too close to either end. PDFs without an outline keep the button hidden. The current theme is shown as one compact icon whose menu contains Light, Sepia, and Dark. Lumen restores each PDF's saved page and zoom after its reader is ready, even when Obsidian opens another note in a new tab during startup.

Select text to open the highlight toolbar, laid out like ePub Reader's: tap a color to highlight the text in it straight away. The tag and note buttons highlight in the color you used last and put the cursor in the tags or note field; copy, define or translate, and close follow. (Older versions also had underline, box and other styles; marks made that way keep their look, and their editor has a button to turn them into a plain highlight.) Nothing is saved merely by choosing a swatch. Click an existing mark to open its individual editor. On desktop, an inspector card does the same; on mobile, tapping a card navigates to the mark and its pencil icon opens the editor. Use the sticky-note icon or **Place a page note** command to place a note anywhere on a page. PDF search marks every exact match on the rendered page, upgrades visible results to PDF.js's exact text-range geometry at every zoom level, and strengthens the selected result. The toolbar's theme controls affect the reading surface and editor together; the chosen theme persists and Lumen button text and icons follow your Obsidian accent colour in every PDF theme.

To mark an image, chart or table, tap the **Capture an area** button (crop icon) in the toolbar, or run **Capture an area (image or table)**, then drag a box around it. The box can continue onto the next pages: keep dragging past the bottom of the page (the view scrolls when you hold near the top or bottom edge), and the parts are joined into one picture. Pick a color and save, or save and add a note. The area is outlined on the page with a small tab in its corner (click the tab to edit it), and a picture of it is saved as `pdf-area-….png` wherever Obsidian's **Settings → Files and links → Default location for new attachments** puts attachments of the PDF's sidecar note (or of the PDF itself, before it has a sidecar). Pictures are found by file name, so you can move them anywhere in the vault. It works like any other annotation: it has a color, note and tags, shows its picture in the Annotations panel, and appears in the sidecar as the embedded picture, `- ![[pdf-area-….png]] #tag *([pg. 3](…))*`. Text inside the area is kept for searching. Deleting an area moves its picture to the trash.

**New version of a PDF?** Open the new file and run **Copy annotations from another version of this PDF**, then pick the earlier version (likely matches are listed first). Text highlights are found again by their wording (spacing and line breaks don't matter), nearest to their old page, and keep their color, style, note and tags. Areas and page notes go to the same spot on the same page, with area pictures retaken from the new file. Color names, added colors and heading order come along too. Anything that can't be found, such as a highlight on a sentence that changed, is kept as a page note on its old page, tagged `#unmatched`, with the old highlighted text and your note. The old version keeps its annotations, and running the command again doesn't add duplicates.

To look up a word, select it and tap the **Define or translate** button (the book icon) in the selection palette. English is looked up in a dictionary and shows its pronunciation, parts of speech and definitions; any other language is translated into English. Nothing is saved unless you ask: **Copy** copies the result, and **Save as highlight** highlights the selection in the chosen color with the result as its note, tagged `#definition` or `#translation`.

This is the only feature that goes online, and only when you tap the button. The selected text is sent to Google Translate (`translate.googleapis.com`) to detect its language and translate it, and, for English words Google has no definition for, to Wiktionary (`en.wiktionary.org`) and the Free Dictionary API (`api.dictionaryapi.dev`). Nothing else from your vault or PDFs is sent.

Right-click a saved mark on desktop, or long-press it on mobile, and choose **Copy link to highlight**. Paste the resulting Markdown link into any note in the same vault; following it opens the PDF, scrolls to the linked annotation, flashes it, and opens its editor. To add more text to a saved annotation, open its editor and use the scan-text icon. Navigate if needed, select the additional text, check the opaque quote preview with muted text beneath the floating **Extend annotation** action, and confirm. Cross-page segments share colour, style, note, tags, link target, inspector card, and deletion as one annotation.

On phones, the toolbar uses two compact touch rows. PDF search, the table of contents, and the annotation inspector open as full-size floating panels that remain raised when the keyboard closes. Tapping a search result, outline heading, or annotation card navigates to the PDF and closes its panel. The selection palette and individual editor remain safe-area-aware floating sheets. On tablets the toolbar returns to one row and the side tools remain docked to the nearest edge. Mobile PDF position and zoom are stored separately from desktop state, so a phone's fit-to-width scale never changes the same document's desktop layout.

Default hotkeys:

| Action | macOS | Windows/Linux |
| --- | --- | --- |
| Toggle PDF search (while a Lumen PDF tab is active) | `Cmd+F` | `Ctrl+F` |
| Toggle annotation inspector | `Cmd+Shift+A` | `Ctrl+Shift+A` |
| Zoom in | `Cmd+Shift+=` | `Ctrl+Shift+=` |
| Zoom out | `Cmd+-` | `Ctrl+-` |
| Reset zoom | `Cmd+0` | `Ctrl+0` |

Previous page, next page, page-note placement, annotation checkpoint, export, legacy import, backup verification, recovery, and **Open current PDF in Lumen annotator** are also available in Obsidian's command palette and can be assigned custom hotkeys.

### Backup, export, and migration commands

- **Export annotations for this PDF** writes a readable Markdown file under `Utilities/PDF Annotator/exports/`. In **Settings → PDF Annotator → Highlights in notes → Export annotations**, choose individual annotated PDFs or select all filtered matches and export them together. Each PDF gets a separate, uniquely named Markdown note with the source PDF path, page headings, quoted highlight text, attached notes, tags, and links back to the exact annotation. Multi-page highlights stay grouped with their one associated note. Exports do not include raw recovery JSON and do not change the source PDFs.
- **Save an annotation checkpoint** saves this device's recent changes; on the device that runs background tasks it also compacts every device's journals into the snapshot.
- **Verify all PDF backup checksums** checks every local backup against its SHA-256 identity.
- **Restore a backed-up PDF** verifies the checksum before creating a non-destructive copy under `Utilities/PDF Annotator/recovered/`.
- **Import legacy annotations for this PDF** explicitly imports compatible user-owned annotation data when present and uses stable IDs to prevent duplicates. Lumen does not scan every Markdown note when a PDF opens.

## Settings

Every heading folds, and each device remembers which ones you've folded. Settings you rarely need are under **More** in their part of the page, or under **Advanced**.

**Make Lumen the default PDF viewer** is enabled initially. Disable it if you want to keep Obsidian's built-in PDF view and open selected PDFs through Lumen's command instead. Restart Obsidian after changing this setting. **PDF theme** sets the persistent light, sepia, or dark reading theme. **Create automatic PDF recovery copies** is disabled by default; enable it only if you want a background bundle copy in addition to your source PDF.

## Contributing

Issues, feature requests, pull requests, forks, and independent builds are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and project boundaries.

```bash
npm ci
npm run typecheck
npm run build
```

The production build is written to `dist/`. For a live development build, set `LUMEN_PDF_ANNOTATOR_MOD_PLUGIN_DIR` to a dedicated test-vault plugin directory and run `npm run dev`.

## Scope and roadmap

Planned work includes additional portable export formats and performance profiling across a wider range of scanned and malformed PDFs and mobile devices.

Please report a reproducible document issue through the bug template. Do not upload a private PDF; use a minimal public or synthetic reproduction whenever possible.

## Clean-room note

Lumen is an independent rewrite from a standalone product specification. Zotero and Alex Annotator helped identify useful interaction concepts in the broader PDF-annotation space, but no source code, assets, styles, or Git history from either project are included. The compatibility importer only reads user-owned annotation data; the interface, current storage format, performance architecture, and implementation are Lumen's own.

## License

[MIT](LICENSE) © 2026 Ben Gutteridge. Bundled dependency notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
