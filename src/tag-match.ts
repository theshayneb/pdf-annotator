// Picks the tags to suggest while typing in an annotation's tag box.
// Pure functions, so they can be tested without Obsidian.

/** The tag being typed: the text after the last comma, without a leading "#". */
export function currentTagQuery(value: string): string {
  return value.slice(value.lastIndexOf(",") + 1).trim().replace(/^#/, "");
}

/** The tags already finished in the box, before the one being typed. */
export function finishedTags(value: string): string[] {
  const cut = value.lastIndexOf(",");
  if (cut < 0) return [];
  return value.slice(0, cut).split(",").map(tag => tag.trim().replace(/^#/, "")).filter(Boolean);
}

/** The box's text with the tag being typed replaced by `tag`, ready for the next one. */
export function withTagChosen(value: string, tag: string): string {
  return [...finishedTags(value), tag].join(", ") + ", ";
}

// Spaces, "_" and "-" all count as the same separator, so "friends fam"
// finds friends_family.
function fold(text: string): string {
  return text.toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

/**
 * Tags matching `query`, best first: tags that start with it, then tags with
 * a word or nested part that starts with it, then any other tag containing
 * it. Within each group, the most used come first. Tags already in the box
 * are left out. An empty query lists the most used tags.
 */
export function rankTags(query: string, counts: ReadonlyMap<string, number>, exclude: Iterable<string> = [], limit = 50): string[] {
  const q = fold(query);
  const skip = new Set(Array.from(exclude, tag => tag.toLowerCase()));
  const scored: Array<{ tag: string; rank: number; count: number }> = [];
  for (const [tag, count] of counts) {
    if (skip.has(tag.toLowerCase())) continue;
    const t = fold(tag);
    let rank: number;
    if (!q || t.startsWith(q)) rank = 0;
    else if (t.split(/[ /]/).some(part => part.startsWith(q)) || t.includes(`/${q}`)) rank = 1;
    else if (t.includes(q)) rank = 2;
    else continue;
    scored.push({ tag, rank, count });
  }
  scored.sort((a, b) => a.rank - b.rank || b.count - a.count || a.tag.localeCompare(b.tag));
  return scored.slice(0, limit).map(item => item.tag);
}
