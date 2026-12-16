/*
 * The book note's `Quotes` property, as ePub Reader keeps it: highlights saved
 * with the Tag button ("Highlight and add tags") are listed there as
 * `"passage #quote #tags"`. Entries the plugin wrote and no longer wants are
 * removed, new ones go at the end, and anything you wrote yourself stays.
 *
 * Ported from ePub Reader (src/annotation-documents.ts) so both plugins write
 * the property the same way.
 */

/** Book note list property that collects highlights saved with "Highlight and add tags". */
export const QUOTES_PROPERTY = "Quotes";
const QUOTE_TAG = "#quote";

function singleLine(value: string, fallback = ""): string {
  return value.replace(/\s+/g, " ").trim() || fallback;
}

/** Turns a highlight tag into an Obsidian tag: spaces become `_` and characters tags cannot hold are dropped. */
export function toObsidianTag(tag: string): string {
  const body = tag.trim().replace(/^#+/, "").replace(/\s+/g, "_").replace(/[^\p{L}\p{N}_/-]/gu, "");
  return body ? `#${body}` : "";
}

/**
 * A highlight as a `Quotes` entry: `passage #quote #tags`. Double quotes inside the passage become single
 * quotes ("…" → '…', “…” → ‘…’) so they never clash with the quotation marks around the entry.
 */
export function quoteEntry(text: string, tags: readonly string[]): string {
  const passage = singleLine(text, "(empty excerpt)").replace(/"/g, "'").replace(/“/g, "‘").replace(/”/g, "’");
  const tagSet = new Set(tags.map(toObsidianTag).filter(Boolean));
  tagSet.delete(QUOTE_TAG);
  return [passage, QUOTE_TAG, Array.from(tagSet).join(" ")].filter(Boolean).join(" ");
}

const FRONTMATTER = /^---\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/;

/** Where the `Quotes` property sits among the frontmatter lines, and what it holds. */
interface QuotesProperty {
  /** The key as written (Obsidian treats property names case-insensitively). */
  key: string;
  start: number;
  /** One past the last line of the property. */
  end: number;
  values: string[];
  indent: string;
}

/**
 * Finds `Quotes` in frontmatter lines, in any of the forms Obsidian or a person writes: a block list
 * (`- "…"` lines), an empty value, `[]`, a one-line `[a, "b"]` list, or a single value. Undefined when
 * absent, null when it is in a form this cannot read safely (a list spread over several `[…]` lines).
 */
function findQuotesProperty(lines: readonly string[]): QuotesProperty | null | undefined {
  const keyPattern = new RegExp(`^(${QUOTES_PROPERTY}):(.*)$`, "i");
  const start = lines.findIndex(line => keyPattern.test(line));
  if (start < 0) return undefined;
  const match = keyPattern.exec(lines[start] ?? "");
  const key = match?.[1] ?? QUOTES_PROPERTY;
  const inline = (match?.[2] ?? "").trim();
  if (!inline || inline === "~" || inline === "null") {
    let end = start + 1;
    let indent = "  ";
    const values: string[] = [];
    while (end < lines.length && /^\s*-(\s|$)/.test(lines[end] ?? "")) {
      indent = /^(\s*)-/.exec(lines[end] ?? "")?.[1] ?? indent;
      const value = unquoteYaml((lines[end] ?? "").replace(/^\s*-\s*/, "").trim());
      if (value) values.push(value);
      end += 1;
    }
    return { key, start, end, values, indent };
  }
  if (inline.startsWith("[")) {
    if (!inline.endsWith("]")) return null;
    return { key, start, end: start + 1, values: splitFlowList(inline.slice(1, -1)), indent: "  " };
  }
  return { key, start, end: start + 1, values: [unquoteYaml(inline)], indent: "  " };
}

/** Splits the inside of a one-line YAML `[…]` list, respecting quoted items. */
function splitFlowList(body: string): string[] {
  const items: string[] = [];
  let current = "";
  let quote = "";
  for (let index = 0; index < body.length; index++) {
    const char = body[index] ?? "";
    if (quote) {
      current += char;
      if (char === "\\" && quote === "\"") {
        current += body[++index] ?? "";
      } else if (char === quote) {
        if (quote === "'" && body[index + 1] === "'") current += body[++index] ?? "";
        else quote = "";
      }
    } else if (char === "\"" || char === "'") {
      quote = char;
      current += char;
    } else if (char === ",") {
      items.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) items.push(current.trim());
  return items.map(unquoteYaml).filter(Boolean);
}

/** The `Quotes` entries in a note's frontmatter, [] when it has none, or null when unreadable. */
export function readQuotesFromFrontmatter(content: string): string[] | null {
  const match = FRONTMATTER.exec(content.replace(/\r\n?/g, "\n"));
  if (!match) return [];
  const property = findQuotesProperty((match[1] ?? "").split("\n"));
  if (property === null) return null;
  return property?.values ?? [];
}

function unquoteYaml(value: string): string {
  if (value.startsWith("\"")) {
    try {
      return String(JSON.parse(value));
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

/**
 * The `Quotes` list after applying the highlights' current entries: entries this plugin generated before
 * (`previous`) and no longer wanted are removed, wanted ones missing are added at the end, and every
 * other entry (written by hand) stays where it is.
 */
export function mergeQuotes(current: readonly string[], wanted: readonly string[], previous: readonly string[]): string[] {
  const wantedSet = new Set(wanted);
  const stale = new Set(previous.filter(entry => !wantedSet.has(entry)));
  const kept = current.filter(entry => !stale.has(entry));
  const present = new Set(kept);
  return [...kept, ...wanted.filter(entry => !present.has(entry) && (present.add(entry), true))];
}

/**
 * Sets `Quotes` in a note's frontmatter to `entries`, written as a block list of double-quoted YAML strings
 * (so the `#` tags stay part of each value), leaving everything else as it is; removes the property when
 * `entries` is empty. A one-line form (`[]`, `[a, b]`, a single value) is rewritten as a block list.
 * Unchanged content when it already holds exactly these entries; null when `Quotes` cannot be read safely.
 */
export function setQuotesInFrontmatter(content: string, entries: readonly string[]): string | null {
  const items = entries.map(entry => JSON.stringify(entry.replace(/\s+/g, " ").trim()));
  const text = content.replace(/\r\n?/g, "\n");
  const match = FRONTMATTER.exec(text);
  if (!match) return items.length ? `---\n${QUOTES_PROPERTY}:\n${items.map(item => `  - ${item}`).join("\n")}\n---\n${text}` : content;
  const lines = (match[1] ?? "").split("\n").filter((line, index, all) => line || index < all.length - 1);
  const property = findQuotesProperty(lines);
  if (property === null) return null;
  if (!property) {
    if (!items.length) return content;
    lines.push(`${QUOTES_PROPERTY}:`, ...items.map(item => `  - ${item}`));
  } else {
    const blockForm = !(lines[property.start] ?? "").slice(property.key.length + 1).trim();
    const sameEntries = property.values.length === entries.length && property.values.every((entry, index) => entry === entries[index]);
    if (sameEntries && (blockForm || !entries.length)) return content;
    lines.splice(property.start, property.end - property.start,
      ...(items.length ? [`${property.key}:`, ...items.map(item => `${property.indent}- ${item}`)] : []));
  }
  return `---\n${lines.join("\n")}\n---\n${text.slice(match[0].length)}`;
}

/** What this device last wrote to a note's `Quotes`, so only those entries are ever removed. */
export interface QuoteRecord {
  /** Entries this device last wrote for the note. */
  generated: string[];
  /** Highlights whose entry was already in `Quotes` before highlights carried the flag. */
  adopted: string[];
}

/** A highlight as `Quotes` sees it: its id, its entry, whether it was saved with the Tag button, and when. */
export interface QuoteCandidate {
  id: string;
  entry: string;
  listed: boolean;
  createdAt: number;
}

/**
 * The note's new `Quotes` list and this device's new record, or a null list when nothing about
 * `Quotes` is managed for the note. Highlights whose entry is already in `Quotes` (added by hand
 * before the flag existed) are adopted once, so deleting the highlight later removes its entry too.
 */
export function quotesFor(candidates: readonly QuoteCandidate[], current: readonly string[], record: QuoteRecord): { quotes: string[] | null; record: QuoteRecord } {
  const currentSet = new Set(current);
  const adopted = new Set(record.adopted);
  for (const candidate of candidates) {
    if (!candidate.listed && !adopted.has(candidate.id) && currentSet.has(candidate.entry)) adopted.add(candidate.id);
  }
  const wanted = [...new Set(candidates
    .filter(candidate => candidate.listed || adopted.has(candidate.id))
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(candidate => candidate.entry))];
  const live = new Set(candidates.map(candidate => candidate.id));
  const next: QuoteRecord = { generated: wanted, adopted: [...adopted].filter(id => live.has(id)).sort() };
  if (!wanted.length && !record.generated.length) return { quotes: null, record: next };
  return { quotes: mergeQuotes(current, wanted, record.generated), record: next };
}
