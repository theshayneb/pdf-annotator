import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { importSource } from "./support/build.mjs";

let q;
before(async () => { q = await importSource("../test/support/quotes-entry.ts"); });

describe("Quotes property (as ePub Reader keeps it)", () => {
  it("writes entries in ePub Reader's format", () => {
    assert.equal(q.quoteEntry('He said "go"  now', ["dune", "to read", "quote"]), "He said 'go' now #quote #dune #to_read");
  });

  it("adds entries to a note's properties, keeping the others and entries written by hand", () => {
    const note = "---\nAttachments:\n  - \"[[Dune.pdf]]\"\nQuotes:\n  - \"Mine #quote\"\n---\n# Dune\n";
    const { quotes } = q.quotesFor([{ id: "a", entry: "Fear #quote", listed: true, createdAt: 1 }], q.readQuotesFromFrontmatter(note), { generated: [], adopted: [] });
    assert.equal(q.setQuotesInFrontmatter(note, quotes),
      "---\nAttachments:\n  - \"[[Dune.pdf]]\"\nQuotes:\n  - \"Mine #quote\"\n  - \"Fear #quote\"\n---\n# Dune\n");
  });

  it("removes an entry it wrote once its highlight is gone, and leaves hand-written ones", () => {
    const { quotes, record } = q.quotesFor([], ["Mine #quote", "Fear #quote"], { generated: ["Fear #quote"], adopted: [] });
    assert.deepEqual(quotes, ["Mine #quote"]);
    assert.deepEqual(record.generated, []);
  });

  it("leaves Quotes alone when no highlight is listed and it never wrote any", () => {
    assert.equal(q.quotesFor([{ id: "a", entry: "x #quote", listed: false, createdAt: 1 }], ["Mine"], { generated: [], adopted: [] }).quotes, null);
  });

  it("adopts a highlight whose entry was already there, so deleting it removes the entry", () => {
    const first = q.quotesFor([{ id: "a", entry: "Fear #quote", listed: false, createdAt: 1 }], ["Fear #quote"], { generated: [], adopted: [] });
    assert.deepEqual(first.record.adopted, ["a"]);
    assert.deepEqual(q.quotesFor([], first.quotes, first.record).quotes, []);
  });

  it("refuses a Quotes list it can't read safely", () => {
    assert.equal(q.readQuotesFromFrontmatter("---\nQuotes: [a,\n  b]\n---\n"), null);
  });
});
