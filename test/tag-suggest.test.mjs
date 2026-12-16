import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { importSource } from "./support/build.mjs";

let t;
before(async () => { t = await importSource("../test/support/tag-entry.ts"); });

const counts = () => new Map([["friends_family", 3], ["family/history", 9], ["fiction", 5], ["to-read", 2], ["sci_fi", 1]]);

describe("tag suggestions", () => {
  it("suggests only for the tag being typed", () => {
    assert.equal(t.currentTagQuery("dune, #fri"), "fri");
    assert.deepEqual(t.finishedTags("dune, #quote, fri"), ["dune", "quote"]);
  });

  it("puts tags that start with the text first, then the most used", () => {
    assert.deepEqual(t.rankTags("f", counts()), ["family/history", "fiction", "friends_family", "sci_fi"]);
  });

  it("treats spaces, _ and - alike", () => {
    assert.deepEqual(t.rankTags("friends fam", counts()), ["friends_family"]);
    assert.deepEqual(t.rankTags("to read", counts()), ["to-read"]);
  });

  it("finds a word or nested part inside a tag", () => {
    assert.deepEqual(t.rankTags("hist", counts()), ["family/history"]);
    assert.deepEqual(t.rankTags("fam", counts()), ["family/history", "friends_family"]);
  });

  it("leaves out tags already in the box", () => {
    assert.deepEqual(t.rankTags("fi", counts(), ["Fiction"]), ["sci_fi"]);
  });

  it("replaces only the tag being typed", () => {
    assert.equal(t.withTagChosen("dune, fri", "friends_family"), "dune, friends_family, ");
    assert.equal(t.withTagChosen("fri", "friends_family"), "friends_family, ");
  });
});
