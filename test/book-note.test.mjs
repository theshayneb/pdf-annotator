import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { importSource } from "./support/build.mjs";

let exporter;
let model;
let obsidian;
before(async () => {
  ({ exporter, model, obsidian } = await importSource("../test/support/export-entry.ts"));
});

/** A small vault of Markdown notes and PDFs, counting writes. */
function makeVault(files) {
  const folders = new Map();
  const folder = path => {
    const key = path.split("/").slice(0, -1).join("/");
    if (!folders.has(key)) folders.set(key, { path: key || "/", isRoot: () => !key });
    return folders.get(key);
  };
  const entries = new Map();
  const text = new Map();
  const add = (path, content) => {
    const file = Object.assign(new obsidian.TFile(), {
      path, name: path.split("/").at(-1), basename: path.split("/").at(-1).replace(/\.[^.]+$/, ""),
      extension: path.split(".").at(-1), parent: folder(path),
    });
    entries.set(path, file);
    text.set(path, content);
    return file;
  };
  for (const [path, content] of Object.entries(files)) add(path, content);
  const vault = {
    writes: [],
    add,
    text,
    getName: () => "Vault",
    getMarkdownFiles: () => [...entries.values()].filter(file => file.extension === "md"),
    getAbstractFileByPath: path => entries.get(path) ?? null,
    cachedRead: async file => text.get(file.path),
    read: async file => text.get(file.path),
    process: async (file, change) => { text.set(file.path, change(text.get(file.path))); vault.writes.push(file.path); },
    create: async (path, content) => { vault.writes.push(path); return add(path, content); },
  };
  return vault;
}

function lookupFor(links, attached = {}) {
  return { linkedFrom: pdf => links[pdf.path] ?? [], attachedFrom: pdf => attached[pdf.path] ?? [], resolve: () => null };
}

function index(...quotes) {
  const result = new model.AnnotationIndex();
  quotes.forEach((quote, number) => result.put({
    ...(quote.startsWith("TAG:") ? { listedInQuotes: true, tags: ["dune"] } : {}),
    id: `h${number}`, kind: "text", page: number + 1, rects: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.02 }],
    quote: quote.replace(/^TAG:/, ""), note: "", tags: quote.startsWith("TAG:") ? ["dune"] : [], color: "#ffd43b", style: "highlight", createdAt: 1_000 + number, updatedAt: 1_000 + number,
  }));
  return result;
}

const BOOK = [
  "---",
  "Attachments:",
  '  - "[[Library/Dune.pdf]]"',
  "---",
  "# Dune",
  "",
  "My review.",
  "",
  "> > > [!quotenew] Quotes & References",
  "> > - A line I wrote myself",
  "",
  "## Afterwards",
  "",
].join("\n");

/** Writes like the plugin does: remembers what was added, as the PDF's palette files would. */
async function exportTo(vault, pdf, idx, layout, lookup, byHand = true, exported = new Set()) {
  const result = await exporter.writeSidecar(vault, pdf, idx, layout, {}, [], lookup, byHand, exported);
  for (const id of result.exported) exported.add(id);
  return { ...result, exported };
}

describe("adding highlights to your book note", () => {
  it("adds the quotes to the book note's callout instead of making a new note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { path, added } = await exportTo(vault, pdf, index("Fear is the mind-killer", "The spice must flow"), "callout");
    assert.equal(path, "Books/Dune.md");
    assert.equal(added, 2);
    assert.deepEqual(vault.writes, ["Books/Dune.md"], "no new note");
    const note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith(BOOK.split("> > >")[0]), "properties and text above are unchanged");
    const lines = note.split("\n");
    const header = lines.indexOf("> > > [!quotenew] Quotes & References");
    assert.equal(lines[header + 1], "> > - A line I wrote myself");
    assert.match(lines[header + 2], /^> > - Fear is the mind-killer #quote .*obsidian:\/\/lumen-pdf-mod\?/);
    assert.match(lines[header + 3], /^> > - The spice must flow #quote /);
    assert.ok(note.includes("\n## Afterwards\n"), "the rest of the note stays");
  });

  it("never changes a line you edited, and only adds new highlights", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const first = await exportTo(vault, pdf, index("One"), "callout");
    // You fix the line by hand.
    vault.text.set("Books/Dune.md", vault.text.get("Books/Dune.md").replace("> > - One #quote", "> > - One, as I prefer it #quote"));
    const edited = vault.text.get("Books/Dune.md");
    vault.writes.length = 0;
    assert.equal((await exportTo(vault, pdf, index("One"), "callout", undefined, false, first.exported)).added, 0);
    assert.deepEqual(vault.writes, [], "nothing written when nothing is new");
    await exportTo(vault, pdf, index("One", "Two"), "callout", undefined, false, first.exported);
    const note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith(edited.trimEnd().split("\n## Afterwards")[0]), "your edit is kept");
    assert.equal(note.match(/> > - One/g).length, 1, "no duplicate");
    assert.match(note, /> > - Two #quote /);
  });

  it("doesn't add back a highlight you deleted from the note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("One", "Two"), "callout");
    vault.text.set("Books/Dune.md", vault.text.get("Books/Dune.md").split("\n").filter(line => !line.startsWith("> > - One")).join("\n"));
    const before = vault.text.get("Books/Dune.md");
    await exportTo(vault, pdf, index("One", "Two"), "callout", undefined, true, exported);
    assert.equal(vault.text.get("Books/Dune.md"), before);
  });

  it("doesn't remove a line when its highlight is deleted from the PDF", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("One", "Two"), "callout");
    const before = vault.text.get("Books/Dune.md");
    await exportTo(vault, pdf, index("One"), "callout", undefined, false, exported);
    assert.equal(vault.text.get("Books/Dune.md"), before);
  });

  it("adds by color under the right heading, inside the markers", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": "# Dune\n\nMy review.\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("One"), "by-color");
    let note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith("# Dune\n\nMy review.\n\n" + exporter.BY_COLOR_START));
    vault.text.set("Books/Dune.md", note.replace("- One", "- One (edited)") + "\nAfter the section.\n");
    await exportTo(vault, pdf, index("One", "Two"), "by-color", undefined, false, exported);
    note = vault.text.get("Books/Dune.md");
    const lines = note.split("\n");
    assert.equal(lines.filter(line => line.startsWith("# <span")).length, 1, "one heading for the color");
    const one = lines.findIndex(line => line.startsWith("- One (edited)"));
    assert.match(lines[one + 1], /^- Two /, "added under the same heading");
    assert.ok(lines.findIndex(line => line.startsWith("%% PDF Annotator highlights: end")) > one + 1, "inside the markers");
    assert.ok(note.endsWith("\nAfter the section.\n"), "text after the section stays");
  });

  it("adds a heading for a new color, before the end marker", () => {
    const note = ["%% PDF Annotator highlights: start %%", "", "# Yellow", "", "- a", "", "%% PDF Annotator highlights: end %%", ""].join("\n");
    assert.equal(exporter.addByColor(note, [{ heading: "# Blue", lines: ["- b"], color: "" }]),
      ["%% PDF Annotator highlights: start %%", "", "# Yellow", "", "- a", "", "# Blue", "", "- b", "", "%% PDF Annotator highlights: end %%", ""].join("\n"));
  });

  it("prefers the book note over a separate note an earlier export made, and leaves that note alone", async () => {
    const stray = "---\nRelated: \"[[Library/Dune.pdf|Dune.pdf]]\"\n---\n\n*No annotations yet.*\n\n%% lumen-sidecar-end: anything you write below this line is kept when the sidecar is re-exported %%\n";
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK, "Dune.md": stray });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const lookup = lookupFor({ "Library/Dune.pdf": ["Books/Dune.md", "Dune.md"] });
    assert.equal(await exporter.existingSidecarPath(vault, pdf, lookup), "Books/Dune.md");
    assert.equal((await exportTo(vault, pdf, index("One"), "callout", lookup, false)).path, "Books/Dune.md");
    assert.equal(vault.text.get("Dune.md"), stray);
    assert.equal(await exporter.ownSidecarPath(vault, pdf, lookup), "Dune.md");
  });

  it("adds every highlight to a book note made after an earlier note had them", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("One"), "callout");
    vault.add("Books/Dune.md", BOOK);
    await exportTo(vault, pdf, index("One"), "callout", undefined, false, exported);
    assert.match(vault.text.get("Books/Dune.md"), /> > - One #quote /);
  });

  it("picks the same-named note that links to the PDF when there are several", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK, "Movies/Dune.md": "# The film\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { path } = await exportTo(vault, pdf, index("One"), "callout", lookupFor({ "Library/Dune.pdf": ["Books/Dune.md"] }));
    assert.equal(path, "Books/Dune.md");
    assert.equal(vault.text.get("Movies/Dune.md"), "# The film\n");
  });

  it("makes its own note when there is no book note, then only adds to it", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const first = await exportTo(vault, pdf, index("One"), "by-color");
    assert.equal(first.path, "Dune.md");
    vault.text.set("Dune.md", vault.text.get("Dune.md").replace("- One", "- One, rewritten by me") + "My thoughts.\n");
    await exportTo(vault, pdf, index("One", "Two"), "by-color", undefined, false, first.exported);
    const note = vault.text.get("Dune.md");
    assert.ok(note.includes("- One, rewritten by me"));
    assert.match(note, /- Two /);
    assert.ok(note.endsWith("My thoughts.\n"));
  });

  it("adds to an older sidecar without markers, under its headings", async () => {
    const old = "---\nRelated: \"[[Library/Dune.pdf|Dune.pdf]]\"\n---\n\n# <span style=\"color: #ffd43b\">Custom color `#ffd43b`</span>\n\n- One *([pg. 1](obsidian://lumen-pdf-mod?vault=Vault&file=Library%2FDune.pdf&annotation=h0))*\n\n%% lumen-sidecar-end: anything you write below this line is kept when the sidecar is re-exported %%\nMine\n";
    const vault = makeVault({ "Library/Dune.pdf": "", "Dune.md": old });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("One", "Two"), "by-color", undefined, false);
    assert.deepEqual([...exported].sort(), ["Dune.md\th0", "Dune.md\th1"]);
    const note = vault.text.get("Dune.md");
    assert.ok(note.includes("annotation=h0))*\n- Two "));
    assert.ok(note.endsWith("re-exported %%\nMine\n"));
  });

  it("uses the note whose Attachments property links the PDF, even when its name differs", async () => {
    const stray = "---\nRelated: \"[[Library/dune-herbert-1965.pdf|dune-herbert-1965.pdf]]\"\n---\n\n*No annotations yet.*\n\n%% lumen-sidecar-end: anything you write below this line is kept when the sidecar is re-exported %%\n";
    const vault = makeVault({ "Library/dune-herbert-1965.pdf": "", "Books/Dune (Herbert).md": BOOK, "dune-herbert-1965.md": stray, "Reading list.md": "- [[dune-herbert-1965.pdf]]\n" });
    const pdf = vault.getAbstractFileByPath("Library/dune-herbert-1965.pdf");
    const lookup = lookupFor(
      { "Library/dune-herbert-1965.pdf": ["Books/Dune (Herbert).md", "dune-herbert-1965.md", "Reading list.md"] },
      { "Library/dune-herbert-1965.pdf": ["Books/Dune (Herbert).md"] },
    );
    assert.equal(await exporter.existingSidecarPath(vault, pdf, lookup), "Books/Dune (Herbert).md");
    assert.equal((await exportTo(vault, pdf, index("Fear"), "callout", lookup, false)).path, "Books/Dune (Herbert).md");
    assert.match(vault.text.get("Books/Dune (Herbert).md"), /> > - Fear #quote /);
    assert.equal(vault.text.get("dune-herbert-1965.md"), stray);
    assert.equal(vault.text.get("Reading list.md"), "- [[dune-herbert-1965.pdf]]\n");
  });

  it("prefers the Attachments note over a same-named note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune - Frank Herbert.md": BOOK, "Movies/Dune.md": "# The film\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const lookup = lookupFor({}, { "Library/Dune.pdf": ["Books/Dune - Frank Herbert.md"] });
    assert.equal((await exportTo(vault, pdf, index("One"), "callout", lookup)).path, "Books/Dune - Frank Herbert.md");
    assert.equal(vault.text.get("Movies/Dune.md"), "# The film\n");
  });

  it("writes nothing to a book note on an automatic update when there is nothing to add", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": "# Dune\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    await exportTo(vault, pdf, index(), "callout", undefined, false);
    assert.deepEqual(vault.writes, []);
  });

  it("reads the PDF link from an Attachments value in any form", () => {
    assert.deepEqual(exporter.attachmentTargets(["[[Library/Dune.pdf|Dune]]", "[Dune](Library/Dune%20Book.pdf)", "Dune.pdf", 3]), ["Library/Dune.pdf", "Library/Dune Book.pdf", "Dune.pdf"]);
    assert.deepEqual(exporter.attachmentTargets("![[Dune.pdf]]"), ["Dune.pdf"]);
    assert.equal(exporter.isAttachmentsKey("attachments.1"), true);
    assert.equal(exporter.isAttachmentsKey("Related"), false);
  });

  it("adds Tag-button highlights to Quotes, and never removes or changes entries", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const { exported } = await exportTo(vault, pdf, index("TAG:Fear is the mind-killer", "Not tagged"), "callout");
    let note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith('---\nAttachments:\n  - "[[Library/Dune.pdf]]"\nQuotes:\n  - "Fear is the mind-killer #quote #dune"\n---\n'));
    assert.equal(note.includes("Not tagged #quote\""), false);
    vault.text.set("Books/Dune.md", note.replace('"Fear is the mind-killer #quote #dune"', '"Fear is the mind killer #quote #dune"'));
    await exportTo(vault, pdf, index("Not tagged", "TAG:Fear is the mind-killer", "TAG:The spice"), "callout", undefined, false, exported);
    note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith('---\nAttachments:\n  - "[[Library/Dune.pdf]]"\nQuotes:\n  - "Fear is the mind killer #quote #dune"\n  - "The spice #quote #dune"\n---\n'));
  });

  it("adds the callout at the end of a note that has none", () => {
    assert.equal(exporter.addToQuotesCallout("# Dune\n", ["> > - x"]), "# Dune\n\n> > > [!quotenew] Quotes & References\n> > - x\n");
  });
});
