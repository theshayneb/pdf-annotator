import { normalizePath, TFile } from "obsidian";
import type { App, Vault } from "obsidian";
import { annotationUri } from "./links";
import { colorName, hasCustomColorName, orderColors } from "./model";
import type { ColorNames } from "./model";
import type { AnnotationIndex, PdfAnnotation } from "./model";
import { loadQuoteRecord, saveQuoteRecord } from "./device";
import { QuoteCandidate, quoteEntry, quotesFor, QuoteRecord, readQuotesFromFrontmatter, setQuotesInFrontmatter } from "./quotes-property";
import { areaImageName } from "./storage";
import { byColorLines, calloutLine, calloutLines, CALLOUT_HEADER, CALLOUT_ITEM_PREFIX, LayoutEntry, NoteLayout } from "./note-layout";

/** An embed of an area annotation's saved picture. */
function areaEmbed(annotation: PdfAnnotation): string {
  return `![[${areaImageName(annotation.groupId || annotation.id)}]]`;
}


interface ExportEntry {
  anchor: PdfAnnotation;
  members: PdfAnnotation[];
  pages: number[];
}

function escapeInline(value: string): string {
  return value.replace(/[\\`*_{}<>|]/g, "\\$&").replaceAll("[", "\\[").replaceAll("]", "\\]").replace(/[\r\n]+/g, " ");
}

function quoteLines(value: string): string[] {
  return value.trim().split(/\r?\n/).map(line => `> ${line}`);
}

function pageLabel(pages: number[]): string {
  return pages.length === 1 ? `Page ${pages[0]}` : `Pages ${pages.join(", ")}`;
}

function styleLabel(annotation: PdfAnnotation): string {
  if (annotation.kind === "page-note") return "Page note";
  if (annotation.kind === "area") return "Area";
  return annotation.style === "comment" ? "Comment" : annotation.style.charAt(0).toUpperCase() + annotation.style.slice(1);
}

async function exportEntries(index: AnnotationIndex): Promise<ExportEntry[]> {
  const entries: ExportEntry[] = [];
  const logical = index.logicalAll();
  for (let position = 0; position < logical.length; position++) {
    const anchor = logical[position];
    const members = index.inGroup(anchor.id).sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0) || a.createdAt - b.createdAt);
    const pages = Array.from(new Set(members.map(item => item.page))).sort((a, b) => a - b);
    entries.push({ anchor, members, pages });
    if (position > 0 && position % 1_000 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
  }
  entries.sort((a, b) => a.pages[0] - b.pages[0] || a.anchor.createdAt - b.anchor.createdAt || a.anchor.id.localeCompare(b.anchor.id));
  return entries;
}

/** A human-readable export. Recovery snapshots remain a separate, lossless format. */
export async function writeAnnotationExport(vault: Vault, path: string, index: AnnotationIndex, pdfPath: string): Promise<number> {
  const entries = await exportEntries(index);
  const partialPath = `${path}.partial`;
  const header = [
    `# Annotations — ${escapeInline(pdfPath.split("/").at(-1) ?? pdfPath)}`,
    "",
    `**PDF:** ${escapeInline(pdfPath)}  `,
    `**Exported:** ${new Date().toISOString()}  `,
    `**Annotations:** ${entries.length}`,
    "",
  ];
  await vault.adapter.write(partialPath, header.join("\n"));
  try {
    let batch: string[] = [];
    let currentPage = -1;
    for (let entryNumber = 0; entryNumber < entries.length; entryNumber++) {
      const { anchor, members, pages } = entries[entryNumber];
      if (pages[0] !== currentPage) {
        currentPage = pages[0];
        batch.push(`## Page ${currentPage}`, "");
      }
      batch.push(`### ${entryNumber + 1}. ${styleLabel(anchor)} · ${pageLabel(pages)}`, "");
      if (anchor.kind === "area") batch.push(areaEmbed(anchor), "");
      const quoted = members.filter(item => item.kind === "text" && item.quote.trim());
      const sameQuote = new Set(quoted.map(member => member.quote.trim())).size === 1;
      for (const member of sameQuote ? quoted.slice(0, 1) : quoted) {
        if (pages.length > 1 && !sameQuote) batch.push(`*Page ${member.page}*`, "");
        batch.push(...quoteLines(member.quote), "");
      }
      const note = members.find(item => item.id === (anchor.groupId || anchor.id) && item.note.trim())?.note
        ?? members.find(item => item.note.trim())?.note;
      if (note) batch.push("**Note**", "", note.trim(), "");
      const tags = members.find(item => item.tags.length)?.tags ?? [];
      if (tags.length) batch.push(`**Tags:** ${tags.map(escapeInline).join(", ")}`, "");
      const target = anchor.groupId || anchor.id;
      batch.push(`[Open in PDF](${annotationUri(vault.getName(), pdfPath, target)})`, "");
      if (entryNumber === entries.length - 1 || batch.length >= 500) {
        await vault.adapter.append(partialPath, batch.join("\n") + "\n");
        batch = [];
        await new Promise<void>(resolve => window.setTimeout(resolve, 0));
      }
    }
    await vault.adapter.rename(partialPath, path);
    return entries.length;
  } catch (error) {
    if (await vault.adapter.exists(partialPath)) await vault.adapter.remove(partialPath);
    throw error;
  }
}

/**
 * The sidecar's only frontmatter property: a link to the PDF it belongs to.
 * Together with the end marker it is what allows the plugin to overwrite the
 * note; "Related" is a common property name, so it is never trusted alone.
 */
const SIDECAR_PDF_KEY = "Related";
const SIDECAR_END = "%% lumen-sidecar-end: anything you write below this line is kept when the sidecar is re-exported %%";
const SIDECAR_END_PREFIX = "%% lumen-sidecar-end";
// Written by 1.0.8–1.0.24: the PDF path as a plain string.
const PREVIOUS_PDF_KEY = "lumen-pdf";
// Frontmatter written by 1.0.0–1.0.7, still recognised so old sidecars are reused.
const LEGACY_MARKER = "lumen-sidecar";
const LEGACY_PDF_KEY = "lumen-pdf-path";

/** Sidecars live in the vault root: `<pdf name>.md`, then `<pdf name> 2.md`, … on name clashes. */
function sidecarCandidate(pdf: TFile, attempt: number): string {
  return normalizePath(`${pdf.basename}${attempt > 1 ? ` ${attempt}` : ""}.md`);
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function tagLabel(tag: string): string {
  // Obsidian tags cannot contain spaces, so "to read" becomes #to-read. Tags
  // that still are not valid (e.g. only digits) are written as plain text.
  const value = tag.trim().replace(/^#/, "").replace(/\s+/g, "-");
  return /^[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*$/u.test(value) ? `#${value}` : escapeInline(value);
}

/** A color label that Obsidian will not mistake for a tag. */
function markdownColorName(color: string, names: ColorNames): string {
  if (hasCustomColorName(color, names)) return escapeInline(colorName(color, names)).replace(/(^|\s)#/g, "$1\\#");
  const name = colorName(color);
  return name === color ? `Custom color \`${color.replace(/`/g, "")}\`` : name;
}

/** Tags a saved word lookup gets; such entries are written like the ePub reader's lookups. */
const LOOKUP_TAGS = new Set(["definition", "translation"]);

/** One logical annotation in the shared note-layout form. */
function layoutEntry(entry: ExportEntry, vaultName: string, pdfPath: string): LayoutEntry {
  const { anchor, members, pages } = entry;
  const note = members.find(item => item.id === (anchor.groupId || anchor.id) && item.note.trim())?.note
    ?? members.find(item => item.note.trim())?.note ?? "";
  const tags = members.find(item => item.tags.length)?.tags ?? [];
  // Parts of one annotation on several pages usually share the full quote.
  // An area shows its picture instead of the text found inside it.
  const quote = anchor.kind === "area" ? areaEmbed(anchor) : Array.from(new Set(members
    .filter(item => item.kind === "text" && item.quote.trim())
    .map(item => escapeInline(item.quote.replace(/\s+/g, " ").trim()))))
    .join(" … ");
  const pageNote = anchor.kind === "page-note";
  return {
    text: quote || "Page note",
    tags: tags.map(tagLabel),
    note: escapeInline(note.replace(/\s+/g, " ").trim()),
    color: anchor.color,
    pages: pages.map(String),
    link: annotationUri(vaultName, pdfPath, anchor.groupId || anchor.id),
    plain: pageNote || (anchor.kind === "text" && !!note.trim() && tags.some(tag => LOOKUP_TAGS.has(tag.toLowerCase()))),
    pageNote,
  };
}

/**
 * The PDF's annotations in a layout: for the quotes callout, one item line
 * each in reading order (without the callout's header); for headings by
 * color, the headings and their items.
 */
async function layoutBody(index: AnnotationIndex, pdf: TFile, vaultName: string, layout: NoteLayout, names: ColorNames, order: string[]): Promise<string[]> {
  const entries = await exportEntries(index);
  if (layout === "callout") {
    // Reading order: by page, then down the page.
    const ordered = entries.slice().sort((a, b) => a.pages[0] - b.pages[0]
      || (a.members[0]?.rects[0]?.y ?? 0) - (b.members[0]?.rects[0]?.y ?? 0)
      || a.anchor.createdAt - b.anchor.createdAt);
    return ordered.map(entry => calloutLine(layoutEntry(entry, vaultName, pdf.path)));
  }
  const colors = orderColors(Array.from(new Set(entries.filter(entry => entry.anchor.kind !== "page-note").map(entry => entry.anchor.color))), names, order);
  return byColorLines(entries.map(entry => layoutEntry(entry, vaultName, pdf.path)), colors, color => markdownColorName(color, names));
}

/** The PDF's text highlights as `Quotes` sees them, one per logical highlight. */
async function quoteCandidates(index: AnnotationIndex): Promise<QuoteCandidate[]> {
  return (await exportEntries(index))
    .filter(entry => entry.anchor.kind !== "page-note" && entry.anchor.kind !== "area")
    .map(({ anchor, members }) => ({
      id: anchor.groupId || anchor.id,
      entry: quoteEntry(Array.from(new Set(members
        .filter(item => item.kind === "text" && item.quote.trim())
        .map(item => item.quote.replace(/\s+/g, " ").trim()))).join(" … "), members.find(item => item.tags.length)?.tags ?? []),
      listed: members.some(item => item.listedInQuotes),
      createdAt: anchor.createdAt,
    }));
}

/**
 * `content` with its `Quotes` property brought up to date (as ePub Reader keeps
 * it), and this device's new record of what it wrote there. A `Quotes` written
 * in a form that can't be read safely is left alone.
 */
function withQuotes(content: string, path: string, candidates: QuoteCandidate[]): { content: string; record: QuoteRecord | null } {
  const current = readQuotesFromFrontmatter(content);
  if (current === null) {
    console.warn(`PDF Annotator left Quotes in ${path} alone: write it as a list, one entry per line.`);
    return { content, record: null };
  }
  const { quotes, record } = quotesFor(candidates, current, loadQuoteRecord(path));
  if (!quotes) return { content, record };
  return { content: setQuotesInFrontmatter(content, quotes) ?? content, record };
}

/** Markdown for a sidecar note in the PDF's layout: headings by color, or the quotes callout. */
export async function renderSidecarMarkdown(index: AnnotationIndex, pdf: TFile, vaultName: string, layout: NoteLayout, names: ColorNames = {}, order: string[] = []): Promise<string> {
  const body = await layoutBody(index, pdf, vaultName, layout, names, order);
  const lines = [
    "---",
    `${SIDECAR_PDF_KEY}: ${yamlString(`[[${pdf.path}|${pdf.name}]]`)}`,
    "---",
    "",
  ];
  if (!body.length) lines.push("*No annotations yet.*", "");
  if (layout === "callout") {
    if (body.length) lines.push(...calloutLines([]), ...body, "");
  } else {
    lines.push(...body);
  }
  lines.push(SIDECAR_END, "");
  return lines.join("\n");
}

/*
 * A book note: your own note named like the PDF (`Dune.pdf` → `Dune.md`, in
 * any folder), which the annotations are added to, as in ePub Reader. Only
 * the plugin's part of it is ever changed: in the quotes callout layout, the
 * lines under the "Quotes & References" callout that link back into the PDF;
 * in the headings by color layout, the lines between two marker comments.
 * Everything else in the note, its properties included, is left as it is.
 */

/** A link back into a PDF, as written by this plugin (or the original Lumen plugin). */
const PDF_LINK = /\]\(obsidian:\/\/lumen-pdf(?:-mod)?\?[^)\s]*\)/;
/** In the by-color layout, a book note's annotations sit between these lines; the lines between them are rewritten. */
export const BY_COLOR_START = "%% PDF Annotator highlights: start %%";
export const BY_COLOR_END = "%% PDF Annotator highlights: end (the lines between these two are rewritten) %%";
const BY_COLOR_START_PREFIX = "%% PDF Annotator highlights: start";
const BY_COLOR_END_PREFIX = "%% PDF Annotator highlights: end";

function isPdfLine(line: string): boolean {
  return line.startsWith(CALLOUT_ITEM_PREFIX) && PDF_LINK.test(line);
}

/** A line that continues the callout's list: another `> > -` item or an indented continuation of one. */
function isCalloutListLine(line: string): boolean {
  return /^> > (?:-|\s{2,}\S)/.test(line);
}

function calloutHeaderIndex(lines: string[]): number {
  return lines.findIndex(line => line.trim() === CALLOUT_HEADER.trim());
}

function lineStartingWith(lines: string[], prefix: string, from = 0): number {
  for (let index = from; index < lines.length; index++) if ((lines[index] ?? "").trim().startsWith(prefix)) return index;
  return -1;
}

/** The by-color section's first and last line, or null when the note has none. */
function byColorSection(lines: string[]): { start: number; end: number } | null {
  const start = lineStartingWith(lines, BY_COLOR_START_PREFIX);
  if (start < 0) return null;
  const end = lineStartingWith(lines, BY_COLOR_END_PREFIX, start + 1);
  return { start, end: end < 0 ? start : end };
}

/** The layout of the PDF's annotations in a book note, or null when it holds none yet. */
export function bookNoteLayout(content: string): NoteLayout | null {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  if (byColorSection(lines)) return "by-color";
  const header = calloutHeaderIndex(lines);
  if (header < 0) return null;
  for (let index = header + 1; index < lines.length && isCalloutListLine(lines[index] ?? ""); index++) {
    if (isPdfLine(lines[index] ?? "")) return "callout";
  }
  return null;
}

/**
 * Puts the PDF's lines under the note's "Quotes & References" callout. Lines
 * already there that link into the PDF are replaced in place, in reading
 * order; extra ones go after the last of them, or at the end of the callout's
 * list. Lines you wrote yourself stay where they are. A note without the
 * callout gets it at the end.
 */
export function updateQuotesCallout(content: string, lines: string[]): string {
  const original = content.replace(/\r\n?/g, "\n");
  const all = original.split("\n");
  const header = calloutHeaderIndex(all);
  if (header < 0) {
    if (!lines.length) return content;
    const body = original.replace(/\s+$/, "");
    return `${body}${body ? "\n\n" : ""}${[CALLOUT_HEADER, ...lines].join("\n")}\n`;
  }
  let end = header + 1;
  while (end < all.length && isCalloutListLine(all[end] ?? "")) end++;
  const region = all.slice(header + 1, end);
  const slots = region.flatMap((line, index) => isPdfLine(line) ? [index] : []);
  const lastSlot = slots[slots.length - 1];
  const next: string[] = [];
  let used = 0;
  region.forEach((line, index) => {
    if (!isPdfLine(line)) {
      next.push(line);
      return;
    }
    if (used < lines.length) next.push(lines[used] ?? "");
    used++;
    if (index === lastSlot) next.push(...lines.slice(used));
  });
  if (lastSlot === undefined) next.push(...lines);
  const updated = [...all.slice(0, header + 1), ...next, ...all.slice(end)].join("\n");
  return updated === original ? content : updated;
}

/**
 * Writes the by-color section with `lines`. The PDF's lines under the quotes
 * callout are removed (and the callout too, when nothing else is in it), so
 * the note never lists them twice. A new section goes where the callout was,
 * or at the end of the note.
 */
export function updateByColorSection(content: string, lines: string[]): string {
  const original = content.replace(/\r\n?/g, "\n");
  const all = original.split("\n");
  const block = [BY_COLOR_START, "", ...lines, BY_COLOR_END];
  while (block.length > 2 && block[block.length - 2] === "") block.splice(block.length - 2, 1);
  let insertAt = -1;
  const header = calloutHeaderIndex(all);
  if (header >= 0) {
    let end = header + 1;
    while (end < all.length && isCalloutListLine(all[end] ?? "")) end++;
    const region = all.slice(header + 1, end);
    if (region.some(isPdfLine)) {
      const kept = region.filter(line => !isPdfLine(line));
      if (kept.length) {
        all.splice(header + 1, end - header - 1, ...kept);
        insertAt = header + 1 + kept.length;
      } else {
        all.splice(header, end - header);
        insertAt = header;
      }
    }
  }
  const section = byColorSection(all);
  if (section) {
    all.splice(section.start, section.end - section.start + 1, ...block);
  } else if (insertAt >= 0) {
    const before = insertAt > 0 && (all[insertAt - 1] ?? "").trim() ? [""] : [];
    const after = insertAt < all.length && (all[insertAt] ?? "").trim() ? [""] : [];
    all.splice(insertAt, 0, ...before, ...block, ...after);
  } else {
    while (all.length && !(all[all.length - 1] ?? "").trim()) all.pop();
    if (all.length) all.push("");
    all.push(...block, "");
  }
  const updated = all.join("\n");
  return updated === original ? content : updated;
}

/** Turns the by-color section back into the quotes callout's header, so the callout takes its place. */
export function byColorSectionToCallout(content: string): string {
  const all = content.replace(/\r\n?/g, "\n").split("\n");
  const section = byColorSection(all);
  if (!section) return content;
  const hasCallout = all.some((line, index) => (index < section.start || index > section.end) && line.trim() === CALLOUT_HEADER.trim());
  all.splice(section.start, section.end - section.start + 1, ...(hasCallout ? [] : [CALLOUT_HEADER]));
  return all.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** A book note with the PDF's annotations put in, in `layout`. */
export function bookNoteWith(content: string, layout: NoteLayout, lines: string[]): string {
  return layout === "callout" ? updateQuotesCallout(byColorSectionToCallout(content), lines) : updateByColorSection(content, lines);
}

/** The layout a PDF's note (book note or sidecar) is in, judged from its text. */
export function noteLayoutOf(content: string): NoteLayout {
  return bookNoteLayout(content) ?? sidecarLayout(content);
}

/** The layout an existing sidecar was written in, judged from its text. */
export function sidecarLayout(content: string): NoteLayout {
  return content.split(/\r?\n/).some(line => line.trim() === CALLOUT_HEADER) ? "callout" : "by-color";
}

export class SidecarConflictError extends Error {
  constructor(readonly path: string) {
    super(`${path} and its numbered alternatives are already taken, so no sidecar was written.`);
  }
}

function frontmatterValue(frontmatter: string, key: string): string | null {
  const raw = frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*?)\\s*$`, "m"))?.[1];
  if (raw === undefined) return null;
  try { return String(JSON.parse(raw)); } catch { return raw.replace(/^['"]|['"]$/g, ""); }
}

/**
 * The link target of a `Related` property, whether written inline or, after
 * editing it in Obsidian's property editor, as the first item of a list.
 */
function relatedLinkTarget(frontmatter: string): string | null {
  const match = frontmatter.match(new RegExp(`^${SIDECAR_PDF_KEY}:[ \\t]*(.*?)\\s*$(?:\\r?\\n[ \\t]*-[ \\t]*(.*?)\\s*$)?`, "mi"));
  if (!match) return null;
  const raw = match[1] || match[2] || "";
  let value = raw;
  try { value = String(JSON.parse(raw)); } catch { value = raw.replace(/^['"]|['"]$/g, ""); }
  return value.match(/^\[\[([^|\]]+)/)?.[1]?.trim() ?? null;
}

/**
 * Finds notes linking to a PDF and resolves link text to files, so a sidecar
 * can be recognised after it is moved or after Obsidian shortens its link.
 */
/** How sidecars are found through Obsidian's link index: notes linking the PDF, and resolving links. */
export function sidecarLookupFor(app: App): SidecarLookup {
  const cache = app.metadataCache;
  return {
    linkedFrom: pdf => {
      const sources = new Set(Object.entries(cache.resolvedLinks)
        .filter(([source, targets]) => source.endsWith(".md") && targets[pdf.path])
        .map(([source]) => source));
      // Links in properties, in case the link index leaves them out.
      for (const note of app.vault.getMarkdownFiles()) {
        const links = cache.getFileCache(note)?.frontmatterLinks;
        if (links?.some(link => cache.getFirstLinkpathDest(link.link, note.path)?.path === pdf.path)) sources.add(note.path);
      }
      return Array.from(sources);
    },
    attachedFrom: pdf => app.vault.getMarkdownFiles().filter(note => {
      const meta = cache.getFileCache(note);
      if (!meta?.frontmatter) return false;
      const links = [
        ...(meta.frontmatterLinks ?? []).filter(link => isAttachmentsKey(link.key)).map(link => link.link),
        // Also the property's text, in case a value isn't indexed as a link.
        ...Object.entries(meta.frontmatter).filter(([key]) => isAttachmentsKey(key)).flatMap(([, value]) => attachmentTargets(value)),
      ];
      return links.some(link => cache.getFirstLinkpathDest(link, note.path)?.path === pdf.path);
    }).map(note => note.path),
    resolve: (link, sourcePath) => cache.getFirstLinkpathDest(link, sourcePath),
  };
}

/** Whether a property link's key ("Attachments", "Attachments.0", …) is the Attachments property. */
export function isAttachmentsKey(key: string): boolean {
  return key.split(".")[0]?.trim().toLowerCase() === ATTACHMENTS_PROPERTY.toLowerCase();
}

/** The link targets in an Attachments value: `[[Dune.pdf|…]]`, `[Dune](Dune.pdf)` or a plain path, one or a list. */
export function attachmentTargets(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.filter((item): item is string => typeof item === "string").map(item => {
    const text = item.trim();
    const wiki = /^!?\[\[([^|\]#]+)/.exec(text)?.[1];
    if (wiki) return wiki.trim();
    const markdown = /^!?\[[^\]]*\]\(<?([^)>]+?)>?\)$/.exec(text)?.[1];
    if (markdown) {
      try { return decodeURI(markdown.trim()); } catch { return markdown.trim(); }
    }
    return text;
  }).filter(Boolean);
}

/** The property a book note links its PDF in, as in ePub Reader. */
export const ATTACHMENTS_PROPERTY = "Attachments";

export interface SidecarLookup {
  /** Markdown notes that link to the PDF (frontmatter links included). */
  linkedFrom(pdf: TFile): string[];
  /** Markdown notes that link to the PDF in their Attachments property. */
  attachedFrom?(pdf: TFile): string[];
  /** The file a link in `sourcePath` points to, if any. */
  resolve(link: string, sourcePath: string): TFile | null;
}

/**
 * The PDF link a sidecar was written for, "" if unknown, or null if the note
 * is not a sidecar. `named` says the note has the sidecar's own file name,
 * where a `Related` link alone is enough even if the end marker was deleted.
 */
function sidecarOwner(content: string, named = false): string | null {
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (frontmatter === undefined) return null;
  const related = named || content.includes(SIDECAR_END_PREFIX) ? relatedLinkTarget(frontmatter) : null;
  if (related !== null) return related;
  const pdf = frontmatterValue(frontmatter, PREVIOUS_PDF_KEY);
  if (pdf !== null) return pdf;
  if (frontmatterValue(frontmatter, LEGACY_MARKER) !== "true") return null;
  const legacyPath = frontmatterValue(frontmatter, LEGACY_PDF_KEY);
  if (legacyPath !== null) return legacyPath;
  // Sidecars from 1.0.0–1.0.3 only carry the `pdf: "[[path|name]]"` link.
  return frontmatter.match(/^pdf:\s*"\[\[(.+?)\|/m)?.[1] ?? "";
}

/** Whether the note at `path` is this PDF's sidecar (true), another note (false), or an old sidecar of unknown PDF (true). */
function ownsPdf(content: string, path: string, pdf: TFile, lookup: SidecarLookup | undefined, named: boolean): boolean {
  const owner = sidecarOwner(content, named);
  if (owner === null) return false;
  if (owner === "" || owner === pdf.path) return true;
  return lookup?.resolve(owner, path)?.path === pdf.path;
}

/** The note the plugin wrote for this PDF wherever it is: first notes linking to the PDF (it may have been moved), then the vault root names. */
async function findSidecar(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<{ path: string | null; free: string | null }> {
  for (const path of lookup?.linkedFrom(pdf) ?? []) {
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") continue;
    const named = (file.parent?.isRoot() ?? true) && /^(.*?)(?: \d+)?$/.exec(file.basename)?.[1] === pdf.basename;
    if (ownsPdf(await vault.cachedRead(file), path, pdf, lookup, named)) return { path, free: null };
  }
  for (let attempt = 1; attempt <= 100; attempt++) {
    const path = sidecarCandidate(pdf, attempt);
    const existing = vault.getAbstractFileByPath(path);
    if (!existing) return { path: null, free: path };
    if (existing instanceof TFile && ownsPdf(await vault.cachedRead(existing), path, pdf, lookup, true)) return { path, free: null };
  }
  return { path: null, free: null };
}

/**
 * Your note for this PDF, other than a note this plugin wrote:
 * 1. a note linking the PDF in its Attachments property, whatever its name;
 * 2. else a note named like the PDF (`Dune.pdf` → `Dune.md`), in any folder.
 * With several, the one named like the PDF wins, then the one linking it,
 * then the one in the PDF's folder. Several Attachments notes that none of
 * these sets apart: the first by path, so the choice is stable. Several
 * same-named notes with nothing to choose between them: none is guessed.
 */
async function findBookNote(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<{ file: TFile; content: string } | null> {
  const usable = async (file: TFile): Promise<{ file: TFile; content: string } | null> => {
    const content = await vault.cachedRead(file);
    return content.includes(SIDECAR_END_PREFIX) || sidecarOwner(content) !== null ? null : { file, content };
  };
  const inFolder = (file: TFile) => file.parent?.path === pdf.parent?.path;
  const attached: Array<{ file: TFile; content: string }> = [];
  for (const path of Array.from(new Set(lookup?.attachedFrom?.(pdf) ?? [])).sort()) {
    const file = vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") continue;
    const note = await usable(file);
    if (note) attached.push(note);
  }
  if (attached.length) {
    return attached.find(note => note.file.basename === pdf.basename)
      ?? attached.find(note => inFolder(note.file))
      ?? attached[0] ?? null;
  }
  const candidates: Array<{ file: TFile; content: string }> = [];
  for (const file of vault.getMarkdownFiles()) {
    if (file.basename !== pdf.basename) continue;
    const note = await usable(file);
    if (note) candidates.push(note);
  }
  if (candidates.length <= 1) return candidates[0] ?? null;
  const linked = new Set(lookup?.linkedFrom(pdf) ?? []);
  return candidates.find(candidate => linked.has(candidate.file.path))
    ?? candidates.find(candidate => inFolder(candidate.file))
    ?? null;
}

/** Where the PDF's annotations go, and whether that note is your book note or a note the plugin writes whole. */
export interface NoteTarget {
  path: string;
  kind: "book" | "sidecar";
}

/** The note the PDF's annotations go to, if there is one already: your book note, else the plugin's own note. */
async function existingTarget(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<NoteTarget | null> {
  // Your book note always wins, so a note the plugin made earlier is never
  // updated (or recreated) once the book note is there.
  const book = await findBookNote(vault, pdf, lookup);
  if (book) return { path: book.file.path, kind: "book" };
  const sidecar = (await findSidecar(vault, pdf, lookup)).path;
  return sidecar ? { path: sidecar, kind: "sidecar" } : null;
}

/**
 * Where exporting puts the annotations: your book note when there is one (see
 * findBookNote; as ePub Reader does), else the plugin's own note, made in the
 * vault root as `<pdf name>.md` (or `<pdf name> 2.md`, … on a name clash).
 * Your other notes, and other PDFs' notes, are never changed.
 */
async function exportTarget(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<NoteTarget> {
  const book = await findBookNote(vault, pdf, lookup);
  if (book) return { path: book.file.path, kind: "book" };
  const found = await findSidecar(vault, pdf, lookup);
  const path = found.path ?? found.free;
  if (!path) throw new SidecarConflictError(sidecarCandidate(pdf, 1));
  return { path, kind: "sidecar" };
}

/** Where the next export goes (see exportTarget). */
export async function sidecarPath(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<string> {
  return (await exportTarget(vault, pdf, lookup)).path;
}

/** The note holding this PDF's exported annotations (your book note or the plugin's own note), else null. */
export async function existingSidecarPath(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<string | null> {
  return (await existingTarget(vault, pdf, lookup))?.path ?? null;
}

/** The note the plugin wrote whole for this PDF, if there is one (whether or not it is still the one updated). */
export async function ownSidecarPath(vault: Vault, pdf: TFile, lookup?: SidecarLookup): Promise<string | null> {
  return (await findSidecar(vault, pdf, lookup)).path;
}

/**
 * The generated note, but with the note's own properties when they already
 * name this PDF in `Related`: extra `Related` links (such as an earlier
 * version) and properties the user added are kept. Older sidecars get the
 * generated properties.
 */
function keptProperties(content: string, generated: string): string {
  const existing = content.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  const fresh = generated.match(/^---\n[\s\S]*?\n---\n/);
  if (!existing || !fresh || relatedLinkTarget(existing[1]) === null) return generated;
  return `---\n${existing[1].replace(/\r\n/g, "\n")}\n---\n${generated.slice(fresh[0].length)}`;
}

/** Text the user wrote below the end marker, which a re-export keeps. */
function keptText(content: string): string {
  const start = content.indexOf(SIDECAR_END_PREFIX);
  if (start === -1) return "";
  const close = content.indexOf("%%", start + SIDECAR_END_PREFIX.length);
  if (close === -1) return "";
  return content.slice(close + 2).replace(/^\r?\n/, "");
}

/**
 * Writes the PDF's annotations, into your book note when there is one, else
 * into the plugin's own note. An automatic update (`byHand` false) doesn't
 * add an empty section to a book note. In a book note only the plugin's part is
 * changed. The plugin's own note is rewritten whole, keeping your properties
 * and anything below its end marker. Nothing is written when the note
 * already says this. Returns the note's path.
 */
export async function writeSidecar(vault: Vault, pdf: TFile, index: AnnotationIndex, layout: NoteLayout, names: ColorNames = {}, order: string[] = [], lookup?: SidecarLookup, byHand = false): Promise<string> {
  const target = byHand ? await exportTarget(vault, pdf, lookup) : await existingTarget(vault, pdf, lookup) ?? await exportTarget(vault, pdf, lookup);
  const { path } = target;
  const existing = vault.getAbstractFileByPath(path);
  const candidates = await quoteCandidates(index);
  let record: QuoteRecord | null = null;
  const finish = (content: string): string => {
    const result = withQuotes(content, path, candidates);
    record = result.record;
    return result.content;
  };
  if (target.kind === "book") {
    if (!(existing instanceof TFile)) throw new Error(`${path} could not be found.`);
    const body = await layoutBody(index, pdf, vault.getName(), layout, names, order);
    const current = await vault.read(existing);
    // An automatic update doesn't add an empty section to a note that has none.
    if (!byHand && !bookNoteLayout(current) && index.all().length === 0) return path;
    if (finish(bookNoteWith(current, layout, body)) !== current) await vault.process(existing, content => finish(bookNoteWith(content, layout, body)));
    if (record) saveQuoteRecord(path, record);
    return path;
  }
  const generated = await renderSidecarMarkdown(index, pdf, vault.getName(), layout, names, order);
  if (existing instanceof TFile) {
    // Nothing is written when the note already says this (no needless Sync traffic or merges).
    const current = await vault.read(existing);
    const currentNamed = (existing.parent?.isRoot() ?? true) && /^(.*?)(?: \d+)?$/.exec(existing.basename)?.[1] === pdf.basename;
    if (ownsPdf(current, path, pdf, lookup, currentNamed || current.includes(SIDECAR_END_PREFIX))
      && finish(keptProperties(current, generated) + keptText(current)) === current) {
      if (record) saveQuoteRecord(path, record);
      return path;
    }
    let changed = false;
    await vault.process(existing, content => {
      // Checked again in case the note changed since it was found.
      const named = (existing.parent?.isRoot() ?? true) && /^(.*?)(?: \d+)?$/.exec(existing.basename)?.[1] === pdf.basename;
      if (!ownsPdf(content, path, pdf, lookup, named || content.includes(SIDECAR_END_PREFIX))) return content;
      changed = true;
      return finish(keptProperties(content, generated) + keptText(content));
    });
    if (!changed) throw new Error(`${path} no longer looks like this PDF's sidecar, so it was left unchanged.`);
  } else if (existing) {
    throw new SidecarConflictError(path);
  } else {
    await vault.create(path, finish(generated));
  }
  if (record) saveQuoteRecord(path, record);
  return path;
}
