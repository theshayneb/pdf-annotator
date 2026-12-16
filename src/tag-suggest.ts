import { AbstractInputSuggest, App, getAllTags } from "obsidian";
import { currentTagQuery, finishedTags, rankTags, withTagChosen } from "./tag-match";

/** Counts every tag used in the vault's notes, plus `extra` (such as tags on this PDF's annotations). */
export function vaultTagCounts(app: App, extra: Iterable<string> = []): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (raw: string) => {
    const tag = raw.replace(/^#/, "");
    if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  };
  for (const file of app.vault.getMarkdownFiles()) {
    const cache = app.metadataCache.getFileCache(file);
    if (!cache) continue;
    for (const tag of new Set(getAllTags(cache) ?? [])) add(tag);
  }
  for (const tag of extra) add(tag);
  return counts;
}

const TAG_SUGGEST_OPEN = "lumod-tag-suggest-open";

/** Suggests vault tags while typing in a comma-separated tag box. */
export class TagSuggest extends AbstractInputSuggest<string> {
  private counts: Map<string, number> | null = null;

  constructor(app: App, private readonly input: HTMLInputElement, private readonly extraTags: () => Iterable<string>) {
    super(app, input);
    this.limit = 50;
  }

  protected getSuggestions(): string[] {
    // Counted once per box, the first time it is used.
    this.counts ??= vaultTagCounts(this.app, this.extraTags());
    const value = this.input.value;
    return rankTags(currentTagQuery(value), this.counts, finishedTags(value), this.limit);
  }

  // Obsidian draws suggestions in a popover below the annotation editor's
  // layer, so the editor would cover them. While the list is open, a class on
  // the page lifts it above the editor (see styles.css).
  open(): void {
    super.open();
    this.input.ownerDocument.body.classList.add(TAG_SUGGEST_OPEN);
  }

  close(): void {
    this.input.ownerDocument.body.classList.remove(TAG_SUGGEST_OPEN);
    super.close();
  }

  renderSuggestion(tag: string, el: HTMLElement): void {
    el.setText(`#${tag}`);
  }

  selectSuggestion(tag: string): void {
    this.input.value = withTagChosen(this.input.value, tag);
    // Let the box save, as if the tag had been typed.
    this.input.dispatchEvent(new Event("input", { bubbles: true }));
    this.input.focus();
    this.close();
  }
}
