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

describe("exporting into your book note", () => {
  it("adds the quotes to the book note's callout instead of making a new note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const lookup = lookupFor({ "Library/Dune.pdf": ["Books/Dune.md"] });
    const path = await exporter.writeSidecar(vault, pdf, index("Fear is the mind-killer", "The spice must flow"), "callout", {}, [], lookup, true);
    assert.equal(path, "Books/Dune.md");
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

  it("replaces its own lines on the next export, and writes nothing when nothing changed", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], undefined, true);
    await exporter.writeSidecar(vault, pdf, index("One", "Two"), "callout", {}, [], undefined, false);
    const note = vault.text.get("Books/Dune.md");
    assert.equal(note.match(/#quote/g).length, 2, "no duplicates");
    assert.ok(note.includes("> > - A line I wrote myself"));
    vault.writes.length = 0;
    await exporter.writeSidecar(vault, pdf, index("One", "Two"), "callout", {}, [], undefined, false);
    assert.deepEqual(vault.writes, []);
  });

  it("uses marked headings by color, and switching layouts never lists a quote twice", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], undefined, true);
    await exporter.writeSidecar(vault, pdf, index("One"), "by-color", {}, [], undefined, true);
    let note = vault.text.get("Books/Dune.md");
    assert.ok(note.includes(exporter.BY_COLOR_START) && note.includes(exporter.BY_COLOR_END));
    assert.equal(note.match(/^- One /gm)?.length, 1);
    assert.equal(note.includes("#quote"), false);
    assert.ok(note.includes("> > - A line I wrote myself"), "your own callout lines stay");
    await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], undefined, false);
    note = vault.text.get("Books/Dune.md");
    assert.equal(note.includes(exporter.BY_COLOR_START), false);
    assert.equal(note.match(/#quote/g).length, 1);
  });

  it("prefers the book note over a separate note an earlier export made", async () => {
    const stray = "---\nRelated: \"[[Library/Dune.pdf|Dune.pdf]]\"\n---\n\n*No annotations yet.*\n\n%% lumen-sidecar-end: anything you write below this line is kept when the sidecar is re-exported %%\n";
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK, "Dune.md": stray });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const lookup = lookupFor({ "Library/Dune.pdf": ["Books/Dune.md", "Dune.md"] });
    // Automatic updates go to the book note too, not to the earlier note.
    assert.equal(await exporter.existingSidecarPath(vault, pdf, lookup), "Books/Dune.md");
    assert.equal(await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], lookup, false), "Books/Dune.md");
    assert.equal(vault.text.get("Dune.md"), stray, "the earlier note is left alone");
    assert.equal(await exporter.existingSidecarPath(vault, pdf, lookup), "Books/Dune.md");
    assert.equal(await exporter.ownSidecarPath(vault, pdf, lookup), "Dune.md");
  });

  it("picks the same-named note that links to the PDF when there are several", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK, "Movies/Dune.md": "# The film\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const path = await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], lookupFor({ "Library/Dune.pdf": ["Books/Dune.md"] }), true);
    assert.equal(path, "Books/Dune.md");
    assert.equal(vault.text.get("Movies/Dune.md"), "# The film\n");
  });

  it("still makes its own note when there is no book note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    assert.equal(await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], undefined, true), "Dune.md");
    assert.ok(vault.text.get("Dune.md").includes("%% lumen-sidecar-end"));
  });

  it("lists highlights saved with the Tag button in the book note's Quotes property", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": BOOK });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    await exporter.writeSidecar(vault, pdf, index("TAG:Fear is the mind-killer", "Not tagged"), "callout", {}, [], undefined, true);
    const note = vault.text.get("Books/Dune.md");
    assert.ok(note.startsWith('---\nAttachments:\n  - "[[Library/Dune.pdf]]"\nQuotes:\n  - "Fear is the mind-killer #quote #dune"\n---\n'));
    assert.equal(note.includes("Not tagged #quote\""), false);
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
    assert.equal(await exporter.writeSidecar(vault, pdf, index("Fear"), "callout", {}, [], lookup, false), "Books/Dune (Herbert).md");
    assert.match(vault.text.get("Books/Dune (Herbert).md"), /> > - Fear #quote /);
    assert.equal(vault.text.get("dune-herbert-1965.md"), stray, "the note made earlier is left alone");
    assert.equal(vault.text.get("Reading list.md"), "- [[dune-herbert-1965.pdf]]\n", "a note that only mentions the PDF is never changed");
  });

  it("prefers the Attachments note over a same-named note", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune - Frank Herbert.md": BOOK, "Movies/Dune.md": "# The film\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    const lookup = lookupFor({}, { "Library/Dune.pdf": ["Books/Dune - Frank Herbert.md"] });
    assert.equal(await exporter.writeSidecar(vault, pdf, index("One"), "callout", {}, [], lookup, true), "Books/Dune - Frank Herbert.md");
    assert.equal(vault.text.get("Movies/Dune.md"), "# The film\n");
  });

  it("doesn't add an empty section to a book note on an automatic update", async () => {
    const vault = makeVault({ "Library/Dune.pdf": "", "Books/Dune.md": "# Dune\n" });
    const pdf = vault.getAbstractFileByPath("Library/Dune.pdf");
    await exporter.writeSidecar(vault, pdf, index(), "callout", {}, [], undefined, false);
    assert.deepEqual(vault.writes, []);
  });

  it("reads the PDF link from an Attachments value in any form", () => {
    assert.deepEqual(exporter.attachmentTargets(["[[Library/Dune.pdf|Dune]]", "[Dune](Library/Dune%20Book.pdf)", "Dune.pdf", 3]), ["Library/Dune.pdf", "Library/Dune Book.pdf", "Dune.pdf"]);
    assert.deepEqual(exporter.attachmentTargets("![[Dune.pdf]]"), ["Dune.pdf"]);
    assert.equal(exporter.isAttachmentsKey("attachments.1"), true);
    assert.equal(exporter.isAttachmentsKey("Related"), false);
  });

  it("adds the callout at the end of a book note that has none", () => {
    assert.equal(exporter.updateQuotesCallout("# Dune\n", ["> > - x"]), "# Dune\n\n> > > [!quotenew] Quotes & References\n> > - x\n");
  });
});
