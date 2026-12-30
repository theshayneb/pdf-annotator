import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { importSource } from "./support/build.mjs";

let t;
before(async () => {
  const { window } = new JSDOM("<!doctype html><body></body>");
  for (const name of ["document", "HTMLElement", "Element"]) globalThis[name] = window[name];
  t = await importSource("../test/support/settings-entry.ts", fileURLToPath(new URL("./support/obsidian-settings.ts", import.meta.url)));
});

function setup() {
  const local = new Map();
  const app = {
    loadLocalStorage: key => local.get(key) ?? null,
    saveLocalStorage: (key, value) => void local.set(key, value),
  };
  t.initDevice(app);
  const saved = [];
  const host = {
    app,
    settings: { defaultViewer: true, pdfTheme: "light", interfaceTheme: "dark", openAnnotationsPanel: true, legacyAnnotationFolder: "Old", automaticPdfBackups: false, sidecarAutoUpdate: true },
    background: { lastRun: () => 0, tick: () => { saved.push(["tick"]); return Promise.resolve(); } },
    updateSetting: (key, value) => { saved.push([key, value]); return Promise.resolve(); },
    setPdfTheme: value => { saved.push(["pdfTheme", value]); return Promise.resolve(); },
    setInterfaceTheme: value => { saved.push(["interfaceTheme", value]); return Promise.resolve(); },
  };
  const tab = new t.PdfSettingTab(host, () => saved.push(["export"]));
  document.body.replaceChildren(tab.containerEl);
  tab.display();
  return { tab, page: t.settingsPage(tab.containerEl, "lumod"), saved };
}

describe("settings screen", () => {
  it("has every setting, each under its heading", () => {
    assert.deepEqual(setup().page.rows(), {
      "This device": ["Run background tasks on this device", "Background status"],
      Reading: ["Make PDF Annotator the default PDF viewer", "PDF theme", "Interface theme", "Open the annotations panel automatically"],
      "Highlights in notes": ["Add new highlights to the note automatically", "Export annotations"],
      "Highlights in notes > More": ["Legacy annotation folder"],
      Advanced: ["Create automatic PDF recovery copies"],
    });
  });

  it("folds every heading, remembers it, and opens or closes them all", () => {
    const { tab, page } = setup();
    assert.deepEqual(page.headings(false), ["More", "Advanced"]);
    page.expandAll();
    assert.deepEqual(page.headings(false), []);
    page.collapseAll();
    page.press("Reading");
    tab.display();
    assert.deepEqual(page.headings(true), ["Reading"]);
  });

  it("saves each setting", async () => {
    const { tab, page, saved } = setup();
    await page.control("Make PDF Annotator the default PDF viewer").use(false);
    await page.control("PDF theme").use("sepia");
    await page.control("Interface theme").use("pdf");
    await page.control("Open the annotations panel automatically").use(false);
    await page.control("Add new highlights to the note automatically").use(false);
    await page.control("Export annotations").use();
    await page.control("Legacy annotation folder").use(" /Notes/PDFs/ ");
    await page.control("Legacy annotation folder").use("");
    await page.control("Create automatic PDF recovery copies").use(true);
    assert.deepEqual(saved, [
      ["defaultViewer", false], ["pdfTheme", "sepia"], ["interfaceTheme", "pdf"], ["openAnnotationsPanel", false],
      ["sidecarAutoUpdate", false], ["export"], ["legacyAnnotationFolder", "Notes/PDFs"], ["legacyAnnotationFolder", "PDF annotations"],
      ["automaticPdfBackups", true],
    ]);
    await page.control("Run background tasks on this device").use(false);
    assert.equal(t.runsBackgroundTasks(), false);
    assert.match(tab.containerEl.textContent, /Off on this device/);
    await page.control("Run background tasks on this device").use(true);
    assert.equal(t.runsBackgroundTasks(), true);
    assert.deepEqual(saved.at(-1), ["tick"]);
  });
});
