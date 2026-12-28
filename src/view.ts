import { FileView, FuzzySuggestModal, Menu, Notice, Platform, Scope, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import type { PDFDocumentProxy, PDFPageProxy, PDFWorker, RenderTask, TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import type { TextLayer } from "pdfjs-dist/types/src/display/text_layer";
import { annotationMarkdownLink } from "./links";
import { AnnotationIndex, colorName, ColorNames, compareColors, hasCustomColorName, MARK_COLORS, MAX_EXTRA_COLORS, orderColors, MarkStyle, newAnnotation, newPageNote, NormalizedRect, PdfAnnotation } from "./model";
import { annotationTarget, comparableFileName, QuoteAnnotationRecord, quoteAnnotations } from "./legacy";
import { loadPdf } from "./pdf-runtime";
import {
  cacheOutlineHeadingLocation,
  centeredOutlineScrollTop,
  currentOutlineEntry,
  filterOutlineEntries,
  findExactOutlineHeading,
  outlineDestinationOffset,
  ResolvedOutlineEntry,
  resolvePdfOutline,
} from "./outline";
import { existingSidecarPath, noteLayoutOf, NoteWrite, ownSidecarPath, SidecarConflictError, SidecarLookup, sidecarLookupFor, writeSidecar } from "./annotation-export";
import { runsBackgroundTasks, syncSettled } from "./device";
import { chooseColorOrder, chooseNoteLayout, NoteLayout } from "./note-layout";
import { HighlightColorsModal } from "./highlight-colors";
import { AnnotationFilters, DEFAULT_FILTERS, FilterBar, isUnfiltered, matchesDate } from "./annotation-filters";
import { AnnotationBundleInfo, AnnotationRepository, areaImageName, DocumentBundle, ensureFolder, LegacyAnnotationRecord, listAnnotationBundles, loadLegacyAnnotations, openBundle } from "./storage";
import { compactText, locateQuote } from "./version-match";
import { lookUpSelection, lookupSummary, lookupTag } from "./word-lookup";
import { LookupPanel } from "./lookup-panel";
import { TagSuggest } from "./tag-suggest";
import { startsNewLine } from "./text-join";

export const LUMEN_VIEW_TYPE = "lumen-pdf-mod-view";
export type PdfTheme = "light" | "sepia" | "dark";
/** Theme for the plugin's own panels and toolbars, independent of the PDF page theme. */
export type InterfaceTheme = "dark" | "light" | "pdf";

const THEME_CLASSES = ["theme-light", "theme-sepia", "theme-dark", "pdf-theme-light", "pdf-theme-sepia", "pdf-theme-dark", "lumod-ui-follow"];
const CARD_HEIGHT = 132;
const CARD_OVERSCAN = 5;
const MAX_INSPECTOR_SCROLL_HEIGHT = 1_000_000;
const MAX_CANVAS_PIXELS = 12_000_000;
const MAX_MARK_CANVAS_PIXELS = 4_000_000;
const MAX_SEARCH_CACHE_CHARS = 24_000_000;
const MAX_SEARCH_CACHE_SPANS = 150_000;
const MAX_SEARCH_RECTS_PER_PAGE = 300;
const MAX_DOM_MARK_RECTS = 96;
const MARK_RECTS_PER_FRAME = 1_200;
const MARK_RECTS_PER_SCROLL_FRAME = 240;
const MARK_HIT_GRID_SIZE = 32;
const PAGE_BUILD_BATCH = 64;
const MAX_CONCURRENT_PAGE_MOUNTS = 1;
const PAGE_UNMOUNT_DELAY_MS = 1_800;
const SCROLL_IDLE_DELAY_MS = 140;
const PAGE_PREVIEW_DELAY_MS = 90;
const TEXT_LAYER_IDLE_DELAY_MS = 80;
const PAGE_DETAIL_DELAY_MS = 480;
const SCROLL_PREVIEW_DPR = .65;
const CURRENT_PAGE_VIEWPORT_FRACTION = .12;
const CURRENT_PAGE_MIN_OFFSET = 72;
const CURRENT_PAGE_MAX_OFFSET = 160;
const SEARCH_WHITESPACE = /\s/;
const MOBILE_MAX_CANVAS_PIXELS = 6_000_000;
const MOBILE_MAX_MARK_CANVAS_PIXELS = 2_000_000;
const MOBILE_MAX_SEARCH_CACHE_CHARS = 8_000_000;
const MOBILE_MAX_SEARCH_CACHE_SPANS = 55_000;
const MOBILE_MAX_DOM_MARK_RECTS = 48;
const MOBILE_PAGE_BUILD_BATCH = 32;
const MOBILE_CARD_OVERSCAN = 3;
const MOBILE_LONG_PRESS_MS = 560;
const MOBILE_MARK_RECTS_PER_FRAME = 600;
const MOBILE_MARK_RECTS_PER_SCROLL_FRAME = 120;
const MOBILE_MAX_SEARCH_RECTS_PER_PAGE = 180;
const MOBILE_MAX_SEARCH_RESULT_CARDS = 80;
const OUTLINE_PRIORITY_VALIDATION_LIMIT = 12;
const OUTLINE_BACKGROUND_ENTRY_LIMIT = 48;
const OUTLINE_REFINEMENT_PAUSE_MS = 12;

interface ObsidianMobilePlatformMetrics {
  mobileDeviceHeight?: number;
  mobileKeyboardHeight?: number;
  mobileSoftKeyboardVisible?: boolean;
}

interface PageState {
  pageNumber: number;
  shell: HTMLElement;
  stage: HTMLElement | null;
  canvasHost: HTMLElement | null;
  searchHost: HTMLElement | null;
  textHost: HTMLElement | null;
  markHost: HTMLElement | null;
  page?: PDFPageProxy;
  renderTask?: RenderTask;
  textTask?: TextLayer;
  mounted: boolean;
  rendering: boolean;
  canvasReady: boolean;
  canvasDetailReady: boolean;
  textReady: boolean;
  textRendering: boolean;
  wanted: boolean;
  visibleRatio: number;
  renderedPixelRatio: number;
  unmountTimer?: number;
  textTimer?: number;
  renderGeneration: number;
  textGeneration: number;
  markGeneration: number;
  markFrame?: number;
  markHitGrid?: Map<number, PdfAnnotation[]>;
  markWideHits?: PdfAnnotation[];
  searchTextRuns?: SearchTextRun[];
}

interface PendingSelection {
  quote: string;
  pages: Map<number, NormalizedRect[]>;
  x: number;
  y: number;
}

/** A point on a page, in that page's 0–1 coordinates. */
interface AreaPoint {
  page: number;
  x: number;
  y: number;
}

/** One page's part of an area annotation. */
interface AreaPiece {
  page: number;
  rect: NormalizedRect;
}

interface AreaDraft {
  pointerId: number;
  start: AreaPoint;
  end: AreaPoint;
  boxes: Map<number, HTMLElement>;
  clientX: number;
  clientY: number;
  scrollFrame: number;
}

interface SearchHit {
  page: number;
  start: number;
  end: number;
  before: string;
  match: string;
  after: string;
  rects: NormalizedRect[];
}

interface SearchTextRun {
  start: number;
  end: number;
  element: HTMLElement;
  charStarts: number[];
  charEnds: number[];
}

interface NormalizedSearchText {
  text: string;
  charStarts: number[];
  charEnds: number[];
}

interface SearchPageData {
  text: string;
  spans: QuoteTextSpan[];
}

interface QuoteTextSpan {
  start: number;
  end: number;
  rect: NormalizedRect;
}

interface QuotePageIndex {
  page: number;
  start: number;
  end: number;
  spans: QuoteTextSpan[];
}

interface QuoteDocumentIndex {
  text: string;
  pages: QuotePageIndex[];
}

function isPdfTextItem(item: TextContent["items"][number]): item is TextItem {
  return typeof item === "object" && item !== null && "str" in item;
}

function errorName(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "name" in error && typeof error.name === "string"
    ? error.name
    : undefined;
}

/** The color of highlights saved from Define: blue. */
const DEFINITION_COLOR = MARK_COLORS[2];

/** The color last used to highlight text, used by tag and note next time (in every PDF). */
let lastSelectionColor: string = MARK_COLORS[0];

function iconButton(icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = createEl("button");
  button.className = "lumod-icon-button";
  button.setAttribute("aria-label", label);
  setIcon(button, icon);
  button.addEventListener("click", event => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

let outlineHeadingSequence = 0;

function normalizeSearchText(value: string): NormalizedSearchText {
  let text = "";
  const charStarts: number[] = [];
  const charEnds: number[] = [];
  let pendingSpaceStart = -1;
  let pendingSpaceEnd = -1;
  for (let index = 0; index < value.length; index++) {
    if (SEARCH_WHITESPACE.test(value[index])) {
      if (text && pendingSpaceStart < 0) pendingSpaceStart = index;
      if (pendingSpaceStart >= 0) pendingSpaceEnd = index + 1;
      continue;
    }
    if (pendingSpaceStart >= 0) {
      text += " ";
      charStarts.push(pendingSpaceStart);
      charEnds.push(pendingSpaceEnd);
      pendingSpaceStart = -1;
      pendingSpaceEnd = -1;
    }
    text += value[index];
    charStarts.push(index);
    charEnds.push(index + 1);
  }
  return { text, charStarts, charEnds };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function finiteNumber(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function rectangleValues(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const values = value.slice(0, 4).map(item => finiteNumber(item, Number.NaN));
  return values.every(Number.isFinite) ? [values[0], values[1], values[2], values[3]] : null;
}

function firstUnknown(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function parseTags(value: string): string[] {
  return Array.from(new Set(value.split(",").map(tag => tag.trim().replace(/^#/, "")).filter(Boolean)));
}

function markLabel(style: MarkStyle): string {
  if (style === "dashed") return "dashed underline";
  if (style === "dotted") return "dotted underline";
  if (style === "strike") return "strike-through";
  if (style === "comment") return "comment";
  return style;
}

export interface SidecarOptions {
  autoSync: boolean;
}

const SIDECAR_SYNC_DELAY = 1_500;
/** How long to wait before looking again while Sync is still busy. */
const SIDECAR_SETTLE_RETRY = 60_000;

export class LumenPdfView extends FileView {
  private readonly mobileRuntime = Platform.isMobile;
  private pdfDocument: PDFDocumentProxy | null = null;
  private pdfWorker: PDFWorker | null = null;
  private workerPort: Worker | null = null;
  private bundle: DocumentBundle | null = null;
  private index = new AnnotationIndex();
  private rootEl!: HTMLElement;
  private scrollEl!: HTMLElement;
  private pagesEl!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private searchPanel!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private searchResults!: HTMLElement;
  private outlinePanel!: HTMLElement;
  private outlineInput!: HTMLInputElement;
  private outlineList!: HTMLElement;
  private outlineButton: HTMLButtonElement | null = null;
  private outlineEntries: ResolvedOutlineEntry[] = [];
  private outlineFilterTimer = 0;
  private outlineRenderRaf = 0;
  private outlineFocusRaf = 0;
  private activeOutlineId: string | null = null;
  private readonly outlineItemById = new Map<string, HTMLButtonElement>();
  private readonly outlineValidationTasks = new Map<string, Promise<void>>();
  private themeButton: HTMLButtonElement | null = null;
  private inspector!: HTMLElement;
  private inspectorList!: HTMLElement;
  private annotationCount!: HTMLElement;
  private observer: IntersectionObserver | null = null;
  private readonly pages = new Map<number, PageState>();
  private readonly mountedPages = new Set<PageState>();
  private readonly pendingPageMounts: PageState[] = [];
  private readonly queuedPageMounts = new Set<PageState>();
  private activePageMounts = 0;
  private zoom = 1.25;
  private mobileFitMode = this.mobileRuntime;
  private baselineWidth = 760;
  private baselineHeight = 984;
  private currentPage = 1;
  private theme: PdfTheme;
  /** The Annotations panel's filters (shared with ePub Reader's highlights panel). */
  private filters: AnnotationFilters = { ...DEFAULT_FILTERS };
  private filterBar: FilterBar | null = null;
  /** What the filter bar last showed, so it is rebuilt only when that changes. */
  private filterBarKey = "";
  /** Top-level outline headings by page, for the section filter. */
  private outlineSections: Array<{ title: string; page: number }> = [];
  private sidecarTimer = 0;
  // Names for highlight colours in this PDF only, stored in its bundle.
  private colorNames: ColorNames = {};
  private colorNamesVersion = 0;
  // Heading order chosen for this PDF's sidecar, stored in its bundle.
  private colorOrder: string[] = [];
  /** This PDF's note layout, or null until one is chosen. */
  private noteLayout: NoteLayout | null = null;
  // Colors added to this PDF's palette, stored in its bundle.
  private extraColors: string[] = [];
  // The PDF that `bundle` and `index` belong to. `this.file` already points at
  // the next PDF while the previous one is being torn down.
  private bundleFile: TFile | null = null;
  private sidecarConflictReported = false;
  private selection: PendingSelection | null = null;
  private selectionPalette: HTMLElement | null = null;
  private suppressNextSelectionCapture = false;
  private lookupPanel: LookupPanel | null = null;
  private extensionGroupId: string | null = null;
  private editor: HTMLElement | null = null;
  private searchGeneration = 0;
  private inspectorRaf = 0;
  private currentPageRaf = 0;
  private scrollIdleTimer = 0;
  private pagePreviewTimer = 0;
  private pagePreviewReadyAt = 0;
  private pageDetailTimer = 0;
  private pageDetailReadyAt = 0;
  private lastScrollTop = 0;
  private scrollDirection: -1 | 1 = 1;
  private isScrolling = false;
  private pageNotePlacement = false;
  private pageNoteButton: HTMLButtonElement | null = null;
  private areaMode = false;
  private sidecarOpenButton: HTMLButtonElement | null = null;
  private sidecarCheckTimer = 0;
  private externalReloadTimer = 0;
  private areaButton: HTMLButtonElement | null = null;
  private areaDraft: AreaDraft | null = null;
  private readonly pageTextCache = new Map<number, SearchPageData>();
  private pageTextCacheChars = 0;
  private pageTextCacheSpans = 0;
  private readonly searchHitsByPage = new Map<number, SearchHit[]>();
  private activeSearchHit: SearchHit | null = null;
  private inspectorCacheRevision = -1;
  private inspectorCacheKey = "";
  private inspectorCache: PdfAnnotation[] = [];
  private documentGeneration = 0;
  private readerReady = false;
  private pageInput!: HTMLInputElement;
  private pageTotal!: HTMLElement;
  private zoomLabel!: HTMLElement;
  private selectionChangeTimer = 0;
  private mobileResizeTimer = 0;
  private longPressTimer = 0;
  private longPressPointerId: number | null = null;
  private longPressX = 0;
  private longPressY = 0;
  private suppressNextAnnotationClick = false;
  private ignoreContextMenuUntil = 0;
  private mobileSuspended = false;
  private mobileLayoutWidth = 0;
  private mobileViewportBaselineWidth = 0;
  private mobileViewportBaselineHeight = 0;
  private mobilePanelHeight = 0;
  private mobileKeyboardProbeTimer = 0;
  private mobileKeyboardProbeCount = 0;

  constructor(
    leaf: WorkspaceLeaf,
    initialTheme: PdfTheme = "light",
    private readonly onThemeChange?: (theme: PdfTheme) => void,
    private readonly legacyAnnotationFolder = "PDF annotations",
    private readonly automaticPdfBackups = false,
    private readonly onReaderReady?: () => void,
    private readonly sidecarOptions: () => SidecarOptions = () => ({ autoSync: false }),
    private readonly interfaceTheme: () => InterfaceTheme = () => "dark",
    private readonly openInspectorOnLoad: () => boolean = () => true,
  ) {
    super(leaf);
    this.theme = initialTheme;
    // A view scope is active only while this PDF pane has focus. Its bindings
    // shadow inherited/global bindings, so Cmd/Ctrl+F cannot invoke another
    // plugin's find command while it opens Lumen's PDF search.
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "f", () => {
      this.toggleSearch();
      return false;
    });
    this.scope.register(["Mod", "Shift"], "a", () => {
      this.toggleInspector();
      return false;
    });
    this.scope.register(["Mod", "Shift"], "=", () => {
      this.zoomIn();
      return false;
    });
    this.scope.register(["Mod"], "-", () => {
      this.zoomOut();
      return false;
    });
    this.scope.register(["Mod"], "0", () => {
      this.resetZoom();
      return false;
    });
    if (this.mobileRuntime) this.scope.register([], "Escape", () => {
      if (this.lookupPanel?.isOpen) this.closeLookupPanel();
      else if (this.editor) this.closeEditor();
      else if (this.selectionPalette) this.closeSelectionPalette();
      else if (this.searchPanel?.classList.contains("is-open")) this.toggleSearch();
      else if (this.outlinePanel?.classList.contains("is-open")) this.toggleOutline();
      else if (this.inspector?.classList.contains("is-open")) this.toggleInspector();
      else if (this.pageNotePlacement) this.togglePageNotePlacement();
      else if (this.areaMode) this.toggleAreaMode(false);
      else return true;
      return false;
    });
  }

  getViewType(): string { return LUMEN_VIEW_TYPE; }
  getDisplayText(): string { return this.file?.basename ?? "PDF"; }
  getIcon(): string { return "file-text"; }
  canAcceptExtension(extension: string): boolean { return extension.toLowerCase() === "pdf"; }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("lumod-host");
    for (const name of ["create", "delete", "rename"] as const) {
      this.registerEvent(this.app.vault.on(name as "create", file => {
        if (file instanceof TFile && file.extension === "md") this.refreshSidecarButton();
      }));
    }
    // Another device's changes arrive as changed files in this PDF's annotation folder.
    for (const name of ["create", "modify"] as const) {
      this.registerEvent(this.app.vault.on(name as "modify", file => {
        const folder = this.bundle?.folder;
        if (folder && file instanceof TFile && file.path.startsWith(`${folder}/`) && /\.(json|jsonl|md)$/.test(file.name)) this.scheduleExternalReload();
      }));
    }
    if (!this.mobileRuntime) return;
    const doc = this.containerEl.ownerDocument;
    const viewWindow = doc.defaultView;
    this.registerDomEvent(doc, "selectionchange", () => this.scheduleMobileSelectionCapture());
    this.registerDomEvent(doc, "visibilitychange", () => this.handleMobileVisibilityChange());
    this.registerDomEvent(doc, "pointerdown", event => {
      const target = event.target;
      if (!(target instanceof Node) || this.rootEl?.contains(target) || this.selectionPalette?.contains(target) || this.editor?.contains(target)) return;
      // Picking a suggested tag must not close the editor it belongs to.
      if ((target as Element).closest?.(".suggestion-container")) return;
      this.closeSelectionPalette();
      this.closeEditor();
    }, true);
    this.registerDomEvent(doc, "focusin", () => this.startMobileKeyboardProbe());
    this.registerDomEvent(doc, "focusout", () => this.startMobileKeyboardProbe());
    if (viewWindow) this.registerDomEvent(viewWindow, "resize", () => this.scheduleMobileViewportUpdate(40));
    const viewport = viewWindow?.visualViewport;
    if (viewport) {
      const update = () => this.scheduleMobileViewportUpdate(24);
      viewport.addEventListener("resize", update, { passive: true });
      viewport.addEventListener("scroll", update, { passive: true });
      this.register(() => {
        viewport.removeEventListener("resize", update);
        viewport.removeEventListener("scroll", update);
      });
    }
  }

  onResize(): void {
    if (this.mobileRuntime) this.scheduleMobileViewportUpdate();
  }

  async onClose(): Promise<void> {
    await this.teardownDocument();
  }

  async onLoadFile(file: TFile): Promise<void> {
    const generation = ++this.documentGeneration;
    try {
      await this.loadFileContents(file, generation);
    } catch (error) {
      // Say what failed instead of leaving a blank page. Annotations are not
      // touched: the annotation store is only attached after it loaded.
      console.error(`Could not open ${file.path}`, error);
      if (generation === this.documentGeneration) {
        new Notice(`Could not open ${file.name}: ${error instanceof Error ? error.message : String(error)}`, 15000);
      }
    }
  }

  private async loadFileContents(file: TFile, generation: number): Promise<void> {
    await this.teardownDocument(false);
    if (generation !== this.documentGeneration) return;
    const bytes = await this.app.vault.readBinary(file);
    if (generation !== this.documentGeneration) return;
    const bundle = await openBundle(this.app.vault, file, bytes, this.automaticPdfBackups);
    if (generation !== this.documentGeneration) return;
    const indexPromise = bundle.repository.load();
    // Awaited below; this only keeps an early failure from being reported as unhandled.
    indexPromise.catch(() => undefined);
    const loaded = await loadPdf(bytes, this.mobileRuntime);
    if (generation !== this.documentGeneration) {
      try { await loaded.document?.destroy?.(); } catch { /* a newer document owns the view */ }
      try { await Promise.resolve(loaded.worker?.destroy?.()); } catch { /* already gone */ }
      loaded.port?.terminate();
      return;
    }
    this.pdfDocument = loaded.document;
    this.pdfWorker = loaded.worker;
    this.workerPort = loaded.port;
    this.buildShell(file);
    await this.buildPages(generation);
    if (generation !== this.documentGeneration) return;
    this.readerReady = true;
    try { this.onReaderReady?.(); }
    catch (error) { console.warn("Lumen could not initialize PDF view state", error); }
    const index = await indexPromise;
    if (generation !== this.documentGeneration) return;
    let colorNames: ColorNames = {};
    let colorOrder: string[] = [];
    let noteLayout: NoteLayout | null = null;
    let extraColors: string[] = [];
    try {
      const palette = await bundle.repository.loadPalette();
      colorNames = palette.names;
      colorOrder = palette.order;
      noteLayout = palette.layout;
      extraColors = palette.extras;
    } catch (error) { console.error("Lumen could not load color names", error); }
    if (generation !== this.documentGeneration) return;
    this.bundle = bundle;
    this.bundleFile = file;
    this.index = index;
    this.colorNames = colorNames;
    this.colorOrder = colorOrder;
    this.noteLayout = noteLayout;
    this.extraColors = extraColors;
    this.colorNamesVersion++;
    this.sidecarConflictReported = false;
    this.groupSplitHighlights();
    bundle.repository.onChange = () => this.scheduleSidecarSync();
    this.refreshSidecarButton();
    if (!index.size) void this.warnIfContentsChanged(file, bundle.hash, generation);
    for (const state of this.mountedPages) this.renderMarks(state.pageNumber);
    this.refreshInspector();
    // On phones the panel covers the page, so it stays closed there.
    if (this.openInspectorOnLoad() && !Platform.isPhone && !this.inspector.classList.contains("is-open")) this.toggleInspector();
    window.setTimeout(() => {
      if (generation === this.documentGeneration) void this.loadOutline(generation);
    }, 0);
  }

  async onUnloadFile(): Promise<void> {
    await this.teardownDocument();
  }

  toggleSearch(): void {
    const opening = !this.searchPanel.classList.contains("is-open");
    if (opening && this.outlinePanel.classList.contains("is-open")) this.toggleOutline();
    if (opening && this.mobileRuntime && this.inspector.classList.contains("is-open")) this.toggleInspector();
    if (opening) {
      this.searchPanel.addClass("is-open");
      window.setTimeout(() => this.searchInput.focus(), 0);
    } else this.closeSearchPanel(false);
  }

  private closeSearchPanel(keepPdfMatches: boolean): void {
    this.searchPanel.removeClass("is-open");
    if (this.mobileRuntime) this.searchInput.blur();
    if (keepPdfMatches) return;
    this.searchGeneration++;
    this.clearSearchFlashes();
    this.searchInput.value = "";
    this.searchResults.empty();
  }

  toggleOutline(): void {
    if (!this.outlineEntries.length) return;
    const opening = !this.outlinePanel.classList.contains("is-open");
    if (opening && this.searchPanel.classList.contains("is-open")) this.toggleSearch();
    if (opening && this.mobileRuntime && this.inspector.classList.contains("is-open")) this.toggleInspector();
    this.outlinePanel.classList.toggle("is-open", opening);
    this.outlineButton?.classList.toggle("is-active", opening);
    this.outlineButton?.setAttribute("aria-pressed", String(opening));
    if (opening) {
      this.renderOutline();
      window.cancelAnimationFrame(this.outlineFocusRaf);
      this.outlineFocusRaf = window.requestAnimationFrame(() => {
        this.focusCurrentOutlineItem();
        // Off-screen rows can initially use content-visibility's intrinsic
        // height. Recenter once their real height has been laid out.
        this.outlineFocusRaf = window.requestAnimationFrame(() => {
          this.outlineFocusRaf = 0;
          this.focusCurrentOutlineItem();
        });
      });
      if (!this.mobileRuntime) window.setTimeout(() => this.outlineInput.focus(), 0);
    } else if (this.mobileRuntime) {
      this.outlineInput.blur();
    }
  }

  toggleInspector(): void {
    const opening = !this.inspector.classList.contains("is-open");
    if (opening && this.mobileRuntime) {
      if (this.searchPanel.classList.contains("is-open")) this.toggleSearch();
      if (this.outlinePanel.classList.contains("is-open")) this.toggleOutline();
    }
    this.inspector.classList.toggle("is-open", opening);
    this.rootEl.classList.toggle("has-inspector", opening);
    if (opening) this.refreshInspector(true);
    else {
      if (this.mobileRuntime) {
        const active = this.containerEl.ownerDocument.activeElement;
        if (active instanceof HTMLElement && this.inspector.contains(active)) active.blur();
      }
      window.cancelAnimationFrame(this.inspectorRaf);
      this.inspectorList.empty();
      this.inspectorList.scrollTop = 0;
      this.inspector.querySelector(".lumod-inspector-detail")?.remove();
    }
  }

  previousPage(): void { this.goToPage(this.currentPage - 1); }
  nextPage(): void { this.goToPage(this.currentPage + 1); }
  zoomIn(): void { void this.setZoom(this.zoom + 0.25); }
  zoomOut(): void { void this.setZoom(this.zoom - 0.25); }
  resetZoom(): void {
    if (this.mobileRuntime) {
      this.mobileFitMode = true;
      void this.setZoom(this.mobileFitZoom(), true);
      return;
    }
    void this.setZoom(1.25);
  }

  /** Restore lightweight view state without exposing the renderer internals. */
  restorePage(page: number): void { this.goToPage(page, "instant"); }
  restoreZoom(zoom: number, mobileFit = false): Promise<void> {
    if (this.mobileRuntime) {
      this.mobileFitMode = mobileFit;
      const target = mobileFit ? this.mobileFitZoom() : zoom;
      if (Math.abs(target - this.zoom) < .001) return Promise.resolve();
      return this.setZoom(target, true);
    }
    return this.setZoom(zoom);
  }
  isMobileView(): boolean { return this.mobileRuntime; }
  isReaderReady(): boolean { return this.readerReady; }
  usesMobileFit(): boolean { return this.mobileRuntime && this.mobileFitMode; }
  minimumZoom(): number { return this.mobileRuntime ? 0.25 : 0.5; }

  async revealAnnotation(idOrGroupId: string): Promise<boolean> {
    const members = this.index.inGroup(idOrGroupId);
    if (!members.length) return false;
    const target = this.index.get(idOrGroupId) ?? members.slice().sort((a, b) => a.page - b.page || a.createdAt - b.createdAt)[0];
    this.goToPage(target.page);
    const state = this.pages.get(target.page);
    if (state && !state.canvasReady) await this.mountPage(state, true);
    window.setTimeout(() => {
      this.flashAnnotation(this.index.groupId(target));
      const mark = state?.markHost?.querySelector<HTMLElement>(`[data-annotation-id="${target.id}"]`);
      if (mark) this.openEditor(target, mark);
      else if (state) this.openEditorAtRect(target, this.annotationClientRect(target, state));
    }, 360);
    return true;
  }

  /** Toggles drawing a box around an image or table to save it as an area annotation. */
  toggleAreaMode(force = !this.areaMode): void {
    if (force && this.pageNotePlacement) this.togglePageNotePlacement();
    this.areaMode = force;
    if (!force) this.cancelAreaDraft();
    this.areaButton?.classList.toggle("is-active", force);
    this.areaButton?.setAttribute("aria-pressed", String(force));
    this.rootEl?.classList.toggle("is-capturing-area", force);
  }

  togglePageNotePlacement(): void {
    if (!this.pageNotePlacement && this.areaMode) this.toggleAreaMode(false);
    this.pageNotePlacement = !this.pageNotePlacement;
    this.pageNoteButton?.classList.toggle("is-active", this.pageNotePlacement);
    this.pageNoteButton?.setAttribute("aria-pressed", String(this.pageNotePlacement));
    this.rootEl?.classList.toggle("is-placing-page-note", this.pageNotePlacement);
  }

  async checkpointAnnotations(): Promise<void> {
    if (this.bundle) await this.bundle.repository.checkpoint(this.index);
  }

  async flushAnnotationJournal(): Promise<void> {
    if (this.bundle) await this.bundle.repository.flushJournal();
  }

  /** Writes the annotations to the PDF's note: your book note named like it, or the plugin's own `<pdf name>.md`. */
  async exportSidecar(byHand = false): Promise<NoteWrite | null> {
    window.clearTimeout(this.sidecarTimer);
    this.sidecarTimer = 0;
    if (!this.bundle || !this.bundleFile) return null;
    const repository = this.bundle.repository;
    const result = await writeSidecar(this.app.vault, this.bundleFile, this.index, await this.currentNoteLayout(), this.colorNames, this.colorOrder, this.sidecarLookup(), byHand, await repository.loadExported());
    await repository.markExported(result.exported);
    this.refreshSidecarButton();
    return result;
  }

  private scheduleExternalReload(): void {
    window.clearTimeout(this.externalReloadTimer);
    this.externalReloadTimer = window.setTimeout(() => void this.reloadFromDisk().catch(error => {
      console.error("Could not reload annotations changed on another device", error);
    }), 1500);
  }

  /**
   * Reloads this PDF's annotations and colors from disk after another device
   * changed them (through vault sync), so an open PDF shows their changes and
   * never writes its older copy back. Waits while changes made here are still
   * being saved; the plugin's own saves read back unchanged and do nothing.
   */
  private async reloadFromDisk(): Promise<void> {
    const bundle = this.bundle;
    const file = this.bundleFile;
    if (!bundle || !file) return;
    if (bundle.repository.hasPendingWrites) {
      this.scheduleExternalReload();
      return;
    }
    // Every device's files, merged by edit time with what this device has, so a
    // stale copy arriving late can't undo anything.
    const [loaded, { names, extras, order, layout }] = await Promise.all([bundle.repository.load(), bundle.repository.loadPalette()]);
    if (bundle !== this.bundle || bundle.repository.hasPendingWrites) return;
    const fingerprint = (index: AnnotationIndex) => index.all()
      .map(item => `${item.id}\u0000${item.updatedAt}\u0000${item.color}\u0000${item.style}\u0000${item.note}\u0000${item.tags.join(",")}\u0000${item.groupId ?? ""}`)
      .sort().join("\n");
    const annotationsChanged = fingerprint(loaded) !== fingerprint(this.index);
    const colorsChanged = JSON.stringify([names, extras, order]) !== JSON.stringify([this.colorNames, this.extraColors, this.colorOrder]);
    if (layout && layout !== this.noteLayout) this.noteLayout = layout;
    if (!annotationsChanged && !colorsChanged) return;
    if (colorsChanged) {
      this.colorNames = names;
      this.extraColors = extras;
      this.colorOrder = order;
      this.colorNamesVersion++;
    }
    if (annotationsChanged) {
      // An open editor holds the old copy; close it rather than let it save that copy back.
      this.closeEditor();
      this.index = loaded;
      for (const state of this.mountedPages) this.renderMarks(state.pageNumber);
    }
    this.inspectorCacheRevision = -1;
    this.inspectorCacheKey = "";
    this.filterBarKey = "";
    this.refreshInspector();
  }

  /** Shows the "Open sidecar note" button only while this PDF has a sidecar. */
  private refreshSidecarButton(): void {
    window.clearTimeout(this.sidecarCheckTimer);
    this.sidecarCheckTimer = window.setTimeout(() => {
      const file = this.bundleFile;
      const button = this.sidecarOpenButton;
      if (!file || !button) return;
      void existingSidecarPath(this.app.vault, file, this.sidecarLookup()).then(path => {
        if (file === this.bundleFile) button.hidden = !path;
      }).catch(error => console.error("Could not look for the sidecar note", error));
    }, 300);
  }

  private async openExistingSidecar(): Promise<void> {
    if (!this.bundleFile) return;
    const path = await existingSidecarPath(this.app.vault, this.bundleFile, this.sidecarLookup());
    if (path) await this.openSidecar(path);
    else {
      new Notice("This PDF has no sidecar note yet. Use the export button to create one.");
      this.refreshSidecarButton();
    }
  }

  /** Lets the sidecar be found after it is moved or its PDF link is shortened. */
  private sidecarLookup(): SidecarLookup {
    return sidecarLookupFor(this.app);
  }

  /** Show the sidecar note: focus its tab if it is already open, else open it in a new tab. */
  private async openSidecar(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    let existing: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves(leaf => {
      const view = leaf.view as { file?: TFile | null };
      if (!existing && view.file?.path === file.path) existing = leaf;
    });
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return;
    }
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /**
   * This PDF's layout: the one chosen for it, else the one its existing
   * sidecar was written in (remembered from then on), else headings by color.
   */
  private async currentNoteLayout(): Promise<NoteLayout> {
    if (this.noteLayout) return this.noteLayout;
    const file = this.bundleFile;
    const path = file ? await existingSidecarPath(this.app.vault, file, this.sidecarLookup()) : null;
    const note = path ? this.app.vault.getAbstractFileByPath(path) : null;
    if (!(note instanceof TFile)) return "by-color";
    const layout = noteLayoutOf(await this.app.vault.cachedRead(note));
    await this.rememberNoteLayout(layout);
    return layout;
  }

  private async rememberNoteLayout(layout: NoteLayout): Promise<void> {
    this.noteLayout = layout;
    await this.bundle?.repository.saveNoteLayout(layout);
  }

  /** Asks for the order of this PDF's color headings and saves it. False when cancelled. */
  private async chooseHeadingOrder(confirmText: string): Promise<boolean> {
    const counts = new Map<string, number>();
    for (const item of this.index.logicalAll()) {
      if (item.kind !== "page-note") counts.set(item.color, (counts.get(item.color) ?? 0) + 1);
    }
    if (counts.size < 2) return true;
    const colors = orderColors(Array.from(counts.keys()), this.colorNames, this.colorOrder);
    const order = await chooseColorOrder(this.app, colors.map(color => ({ color, label: colorName(color, this.colorNames), count: counts.get(color) ?? 0 })), {
      subject: "this PDF",
      defaultOrder: orderColors(colors, this.colorNames),
      confirmText,
    });
    if (!order) return false;
    this.colorOrder = order.map(color => color.toLowerCase());
    await this.bundle?.repository.saveColorOrder(this.colorOrder);
    return true;
  }

  /**
   * Export the sidecar. The first time, asks which layout this PDF's note
   * uses; with headings by color, lets the user order the headings (the order
   * is saved for this PDF).
   */
  chooseSidecarExport(): void {
    void this.runSidecarExport().catch(error => {
      console.error("Could not export the sidecar note", error);
      new Notice(error instanceof Error ? error.message : "Could not export the sidecar note.", 8000);
    });
  }

  private async runSidecarExport(): Promise<void> {
    if (!this.bundle || !this.bundleFile) return;
    const file = this.bundleFile;
    if (!this.noteLayout && !(await existingSidecarPath(this.app.vault, file, this.sidecarLookup()))) {
      const layout = await chooseNoteLayout(this.app, file.basename);
      if (!layout || file !== this.bundleFile) return;
      await this.rememberNoteLayout(layout);
    }
    if (await this.currentNoteLayout() === "by-color" && !(await this.chooseHeadingOrder("Export"))) return;
    const ownNote = await ownSidecarPath(this.app.vault, file, this.sidecarLookup());
    const result = await this.exportSidecar(true);
    if (!result) return;
    const { path, added } = result;
    const what = added === 0 ? `No new highlights to add to ${path}.` : `${added} ${added === 1 ? "highlight" : "highlights"} added to ${path}.`;
    if (ownNote && ownNote !== path) {
      // Annotations now go into your book note; the separate note made before is left alone.
      new Notice(`${what} The separate note ${ownNote} made earlier is no longer updated; you can delete it.`, 12000);
    } else {
      new Notice(what);
    }
    await this.openSidecar(path);
  }

  /**
   * Chooses the layout new highlights are added in. What is already in the
   * note is never rewritten, so a note keeps any edits made to it.
   */
  changeNoteLayout(): void {
    void (async () => {
      if (!this.bundle || !this.bundleFile) return;
      const file = this.bundleFile;
      const current = await this.currentNoteLayout();
      const layout = await chooseNoteLayout(this.app, file.basename, this.noteLayout ? current : null);
      if (!layout || file !== this.bundleFile) return;
      await this.rememberNoteLayout(layout);
      if (layout === "by-color" && !(await this.chooseHeadingOrder("Save"))) return;
      new Notice("Layout saved. New highlights will be added this way; what's already in the note stays as it is.", 8000);
    })().catch(error => {
      console.error("Could not change the note layout", error);
      new Notice(error instanceof Error ? error.message : "Could not change the note layout.", 8000);
    });
  }

  /**
   * Automatic sidecar updates are background work: only the device that runs
   * background tasks does them, once Sync has gone quiet. Other devices'
   * changes reach the sidecar when they reach that device.
   */
  private scheduleSidecarSync(delay = SIDECAR_SYNC_DELAY): void {
    if (!this.sidecarOptions().autoSync || !runsBackgroundTasks()) return;
    window.clearTimeout(this.sidecarTimer);
    this.sidecarTimer = window.setTimeout(() => {
      if (!syncSettled()) this.scheduleSidecarSync(SIDECAR_SETTLE_RETRY);
      else void this.syncSidecar();
    }, delay);
  }

  /** Adds new highlights to the PDF's note after a change, but only once the note exists. */
  private async syncSidecar(): Promise<void> {
    this.sidecarTimer = 0;
    try {
      if (!this.bundleFile || !(await existingSidecarPath(this.app.vault, this.bundleFile, this.sidecarLookup()))) return;
      await this.exportSidecar();
    } catch (error) {
      if (error instanceof SidecarConflictError) {
        if (!this.sidecarConflictReported) new Notice(`Sidecar not updated: ${error.message}`, 8000);
        this.sidecarConflictReported = true;
      } else {
        console.error("Could not update the sidecar note", error);
        if (!this.sidecarConflictReported) new Notice(`Sidecar not updated: ${error instanceof Error ? error.message : String(error)}`, 8000);
        this.sidecarConflictReported = true;
      }
    }
  }

  async exportAnnotations(): Promise<string | null> {
    if (!this.bundle || !this.file) return null;
    return this.bundle.repository.exportReadable(this.index, this.file.name);
  }

  private buildShell(file: TFile): void {
    this.contentEl.empty();
    this.rootEl = this.contentEl.createDiv({ cls: "lumod-reader" });
    this.applyThemeClasses(this.rootEl);
    this.rootEl.classList.toggle("is-mobile", this.mobileRuntime);
    const appAccent = this.getAppAccentColor();
    if (appAccent) this.rootEl.style.setProperty("--lumod-accent", appAccent);
    this.rootEl.style.setProperty("--lumod-zoom", String(this.zoom));
    this.toolbarEl = this.rootEl.createDiv({ cls: "lumod-toolbar" });
    this.scrollEl = this.rootEl.createDiv({ cls: "lumod-scroll" });
    this.pagesEl = this.scrollEl.createDiv({ cls: "lumod-pages" });
    this.searchPanel = this.rootEl.createDiv({ cls: "lumod-search-panel" });
    this.outlinePanel = this.rootEl.createDiv({ cls: "lumod-outline-panel" });
    this.inspector = this.rootEl.createDiv({ cls: "lumod-inspector" });
    this.buildToolbar(file);
    this.buildSearchPanel();
    this.buildOutlinePanel();
    this.buildInspector();
    this.pagesEl.addEventListener("click", event => {
      if (this.areaMode) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (this.suppressNextAnnotationClick) {
        this.suppressNextAnnotationClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const state = this.pageStateFromEvent(event);
      if (!state) return;
      const mark = event.target instanceof Element ? event.target.closest<HTMLElement>(".lumod-mark") : null;
      const annotation = mark?.dataset.annotationId ? this.index.get(mark.dataset.annotationId) : null;
      if (mark && annotation) {
        event.preventDefault();
        event.stopPropagation();
        this.openEditor(annotation, mark);
        return;
      }
      if (this.pageNotePlacement) {
        event.preventDefault();
        event.stopPropagation();
        this.placePageNote(event, state);
        return;
      }
      this.openDenseAnnotationAtPoint(event, state);
    });
    this.pagesEl.addEventListener("contextmenu", event => {
      if (Date.now() < this.ignoreContextMenuUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (this.mobileRuntime) {
        this.cancelMobileLongPress();
      }
      const state = this.pageStateFromEvent(event);
      if (!state) return;
      const mark = event.target instanceof Element ? event.target.closest<HTMLElement>(".lumod-mark") : null;
      const annotation = mark?.dataset.annotationId ? this.index.get(mark.dataset.annotationId) : null;
      if (annotation) {
        if (this.mobileRuntime) {
          this.suppressNextAnnotationClick = true;
          window.setTimeout(() => { this.suppressNextAnnotationClick = false; }, 900);
        }
        event.preventDefault();
        event.stopPropagation();
        this.showAnnotationMenu(event, annotation);
      } else this.openDenseAnnotationMenuAtPoint(event, state);
    });
    this.pagesEl.addEventListener("pointerdown", event => {
      if (this.areaMode) {
        this.beginAreaDraft(event);
        return;
      }
      if (event.target instanceof Element && event.target.closest(".lumod-mark")) event.stopPropagation();
      if (this.mobileRuntime) this.beginMobileLongPress(event);
    });
    if (this.mobileRuntime) {
      this.pagesEl.addEventListener("pointermove", event => this.moveMobileLongPress(event), { passive: true });
      this.pagesEl.addEventListener("pointerup", event => this.endMobileLongPress(event.pointerId));
      this.pagesEl.addEventListener("pointercancel", event => this.endMobileLongPress(event.pointerId));
      this.scrollEl.addEventListener("pointerup", event => {
        this.endMobileLongPress(event.pointerId);
        this.scheduleMobileSelectionCapture(event.clientX, event.clientY, 40);
      }, { passive: true });
      this.pagesEl.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const mark = event.target instanceof Element ? event.target.closest<HTMLElement>(".lumod-mark") : null;
        const annotation = mark?.dataset.annotationId ? this.index.get(mark.dataset.annotationId) : null;
        if (!mark || !annotation) return;
        event.preventDefault();
        this.openEditor(annotation, mark);
      });
    } else {
      this.scrollEl.addEventListener("mouseup", event => {
        if (this.suppressNextSelectionCapture) {
          this.suppressNextSelectionCapture = false;
          return;
        }
        this.captureSelection(event.clientX, event.clientY);
      });
    }
    this.scrollEl.addEventListener("scroll", () => {
      this.handleScrollActivity();
      window.cancelAnimationFrame(this.currentPageRaf);
      this.currentPageRaf = window.requestAnimationFrame(() => {
        this.updateCurrentPage();
        this.pumpPageMounts();
      });
    }, { passive: true });
    this.rootEl.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !this.lookupPanel?.isOpen) return;
      event.preventDefault();
      this.closeLookupPanel();
    });
    this.rootEl.addEventListener("pointerdown", event => {
      const target = event.target as Node;
      if (this.selectionPalette && !this.selectionPalette.contains(target)) {
        this.suppressNextSelectionCapture = true;
        this.closeSelectionPalette();
      }
      if (this.editor && !this.editor.contains(target) && !(target as Element).closest?.(".lumod-mark")) this.closeEditor();
    });
    if (this.mobileRuntime) {
      this.mobileLayoutWidth = this.rootEl.clientWidth;
      this.updateMobileViewportMetrics();
    }
  }

  private buildToolbar(file: TFile): void {
    this.toolbarEl.setAttribute("aria-label", `${file.name} PDF controls`);

    const pageGroup = this.toolbarEl.createDiv({ cls: "lumod-control-group lumod-page-group" });
    pageGroup.append(iconButton("chevron-left", "Previous page", () => this.previousPage()));
    const pageIndicator = pageGroup.createDiv({ cls: "lumod-page-indicator" });
    const pageInput = pageIndicator.createEl("input", {
      cls: "lumod-page-input",
      attr: { type: "number", min: "1", value: "1", "aria-label": "Page number" },
    });
    pageInput.addEventListener("change", () => this.goToPage(Number(pageInput.value)));
    pageInput.addEventListener("focus", () => pageInput.select());
    pageInput.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.goToPage(Number(pageInput.value));
      pageInput.blur();
    });
    pageIndicator.createSpan({ cls: "lumod-page-separator", text: "/" });
    const pageTotal = pageIndicator.createSpan({ cls: "lumod-page-total", text: "–" });
    pageGroup.append(iconButton("chevron-right", "Next page", () => this.nextPage()));

    const zoomGroup = this.toolbarEl.createDiv({ cls: "lumod-control-group lumod-zoom-group" });
    zoomGroup.append(iconButton("minus", "Zoom out", () => this.zoomOut()));
    const zoomLabel = zoomGroup.createSpan({ cls: "lumod-zoom-label", text: "125%" });
    zoomGroup.append(iconButton("plus", "Zoom in", () => this.zoomIn()));

    const actions = this.toolbarEl.createDiv({ cls: "lumod-toolbar-actions" });
    actions.append(iconButton("search", "Search PDF", () => this.toggleSearch()));
    this.outlineButton = iconButton("list-tree", "Table of contents", () => this.toggleOutline());
    this.outlineButton.removeAttribute("aria-label");
    this.outlineButton.createSpan({ cls: "lumod-visually-hidden", text: "Table of contents" });
    this.outlineButton.addClass("lumod-outline-button");
    this.outlineButton.hidden = true;
    this.outlineButton.setAttribute("aria-pressed", "false");
    actions.append(this.outlineButton);
    actions.append(iconButton("messages-square", "Annotations", () => this.toggleInspector()));
    this.pageNoteButton = iconButton("sticky-note", "Place a page note", () => this.togglePageNotePlacement());
    this.pageNoteButton.setAttribute("aria-pressed", "false");
    actions.append(this.pageNoteButton);
    this.areaButton = iconButton("crop", "Capture an area (image or table)", () => this.toggleAreaMode());
    this.areaButton.setAttribute("aria-pressed", "false");
    actions.append(this.areaButton);
    this.themeButton = iconButton(this.theme === "light" ? "sun" : this.theme === "sepia" ? "coffee" : "moon", `PDF theme: ${this.theme}`, () => this.showThemeMenu());
    this.themeButton.addClass("lumod-theme-button");
    this.themeButton.dataset.theme = this.theme;
    actions.append(this.themeButton);

    this.pageInput = pageInput;
    this.pageTotal = pageTotal;
    this.zoomLabel = zoomLabel;
  }

  private buildSearchPanel(): void {
    const header = this.searchPanel.createDiv({ cls: "lumod-panel-header" });
    header.createSpan({ text: "Find in PDF" });
    header.append(iconButton("x", "Close PDF search", () => this.toggleSearch()));
    const inputWrap = this.searchPanel.createDiv({ cls: "lumod-search-input-wrap" });
    setIcon(inputWrap.createSpan(), "search");
    this.searchInput = inputWrap.createEl("input", { attr: { type: "search", placeholder: "Search this PDF", "aria-label": "Search this PDF" } });
    this.searchResults = this.searchPanel.createDiv({ cls: "lumod-search-results" });
    let timer = 0;
    this.searchInput.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void this.runSearch(this.searchInput.value), 170);
    });
  }

  private buildOutlinePanel(): void {
    const headingId = `lumod-outline-heading-${++outlineHeadingSequence}`;
    this.outlinePanel.setAttribute("role", "region");
    this.outlinePanel.setAttribute("aria-labelledby", headingId);
    const header = this.outlinePanel.createDiv({ cls: "lumod-panel-header" });
    header.createSpan({ text: "Table of contents", attr: { id: headingId } });
    const close = iconButton("x", "Close table of contents", () => this.toggleOutline());
    close.removeAttribute("aria-label");
    close.createSpan({ cls: "lumod-visually-hidden", text: "Close table of contents" });
    header.append(close);
    const inputWrap = this.outlinePanel.createDiv({ cls: "lumod-search-input-wrap" });
    setIcon(inputWrap.createSpan(), "search");
    const label = inputWrap.createEl("label", { cls: "lumod-outline-search-label" });
    label.createSpan({ cls: "lumod-visually-hidden", text: "Filter table of contents" });
    this.outlineInput = label.createEl("input", {
      attr: { type: "search", placeholder: "Filter headings" },
    });
    this.outlineList = this.outlinePanel.createDiv({ cls: "lumod-outline-list", attr: { role: "tree" } });
    this.outlineInput.addEventListener("input", () => {
      window.clearTimeout(this.outlineFilterTimer);
      this.outlineFilterTimer = window.setTimeout(() => this.renderOutline(), 100);
    });
  }

  private async loadOutline(generation: number): Promise<void> {
    const document = this.pdfDocument;
    if (!document) return;
    try {
      const source = await document.getOutline();
      if (generation !== this.documentGeneration || document !== this.pdfDocument) return;
      this.outlineEntries = await resolvePdfOutline(document, source);
      if (generation !== this.documentGeneration || document !== this.pdfDocument) return;
      this.outlineSections = this.outlineEntries
        .filter(entry => entry.depth === 0 && entry.title.trim())
        .map(entry => ({ title: entry.title.trim(), page: entry.pageNumber }))
        .sort((a, b) => a.page - b.page);
      this.refreshInspector();
      if (this.outlineButton) {
        this.outlineButton.hidden = this.outlineEntries.length === 0;
        const name = this.outlineButton.querySelector<HTMLElement>(".lumod-visually-hidden");
        if (name) name.textContent = `Table of contents, ${this.outlineEntries.length} headings`;
      }
      if (this.outlineEntries.length) void this.refineOutlineEntries(generation);
    } catch (error) {
      if (generation === this.documentGeneration) console.warn("Lumen could not load the PDF table of contents", error);
    }
  }

  private prioritizedOutlineEntries(): ResolvedOutlineEntry[] {
    const topLevel = this.outlineEntries.filter(entry => entry.depth === 0);
    if (!topLevel.length) return [];
    // Generated PDFs commonly leave front-matter destinations and the final
    // bibliography stale. Visit the last entry first, then alternate the
    // beginning and end without ever exceeding the fixed validation budget.
    const prioritized: ResolvedOutlineEntry[] = [];
    let first = 0;
    let last = topLevel.length - 1;
    while (first <= last && prioritized.length < OUTLINE_PRIORITY_VALIDATION_LIMIT) {
      if (last >= first) prioritized.push(topLevel[last--]);
      if (first <= last && prioritized.length < OUTLINE_PRIORITY_VALIDATION_LIMIT) prioritized.push(topLevel[first++]);
    }
    return prioritized;
  }

  private async refineOutlineEntries(generation: number): Promise<void> {
    const priority = this.prioritizedOutlineEntries();
    for (const entry of priority) {
      if (generation !== this.documentGeneration) return;
      await this.validateOutlineEntry(entry, generation);
      await new Promise<void>(resolve => window.setTimeout(resolve, OUTLINE_REFINEMENT_PAUSE_MS));
    }
    // Small and ordinary outlines can be completed cooperatively. Large
    // outlines remain lazy after their most useful top-level destinations so
    // a pathological table of contents cannot turn into a document scan.
    if (this.outlineEntries.length > OUTLINE_BACKGROUND_ENTRY_LIMIT) return;
    const priorityIds = new Set(priority.map(entry => entry.id));
    for (const entry of this.outlineEntries) {
      if (generation !== this.documentGeneration) return;
      if (!priorityIds.has(entry.id)) await this.validateOutlineEntry(entry, generation);
      await new Promise<void>(resolve => window.setTimeout(resolve, OUTLINE_REFINEMENT_PAUSE_MS));
    }
  }

  private validateOutlineEntry(entry: ResolvedOutlineEntry, generation: number): Promise<void> {
    if (entry.validation !== "unresolved") return Promise.resolve();
    const pending = this.outlineValidationTasks.get(entry.id);
    if (pending) return pending;
    const document = this.pdfDocument;
    if (!document) return Promise.resolve();
    const task = (async () => {
      const location = await findExactOutlineHeading(
        entry.title,
        entry.declaredPageNumber,
        document.numPages,
        async pageNumber => {
          if (generation !== this.documentGeneration || document !== this.pdfDocument) return null;
          try {
            return await this.getSearchablePageText(pageNumber);
          } catch {
            return null;
          }
        },
      );
      if (generation !== this.documentGeneration || document !== this.pdfDocument) return;
      cacheOutlineHeadingLocation(entry, location);
      this.scheduleOutlineRender();
    })().finally(() => {
      if (this.outlineValidationTasks.get(entry.id) === task) this.outlineValidationTasks.delete(entry.id);
    });
    this.outlineValidationTasks.set(entry.id, task);
    return task;
  }

  private scheduleOutlineRender(): void {
    if (!this.outlinePanel?.classList.contains("is-open") || this.outlineRenderRaf) return;
    this.outlineRenderRaf = window.requestAnimationFrame(() => {
      this.outlineRenderRaf = 0;
      this.renderOutline();
    });
  }

  private renderOutline(): void {
    if (!this.outlineList) return;
    const previousScrollTop = this.outlineList.scrollTop;
    this.outlineList.empty();
    this.outlineItemById.clear();
    const entries = filterOutlineEntries(this.outlineEntries, this.outlineInput?.value ?? "");
    if (!entries.length) {
      this.outlineList.createDiv({ cls: "lumod-empty", text: "No matching headings" });
      return;
    }
    const fragment = createFragment();
    const activeId = currentOutlineEntry(this.outlineEntries, this.currentPage)?.id ?? null;
    this.activeOutlineId = activeId;
    for (const entry of entries) {
      const button = fragment.createEl("button", {
        cls: "lumod-outline-item",
        attr: {
          role: "treeitem",
          "aria-level": String(entry.depth + 1),
        },
      });
      this.outlineItemById.set(entry.id, button);
      if (entry.id === activeId) {
        button.addClass("is-current");
        button.setAttribute("aria-current", "location");
      }
      button.style.setProperty("--lumod-outline-indent", `${Math.min(entry.depth, 12) * 14}px`);
      button.createSpan({ cls: "lumod-outline-title", text: entry.title });
      button.createSpan({
        cls: "lumod-outline-page",
        text: `p. ${entry.pageNumber}`,
      });
      button.addEventListener("click", () => void this.navigateToOutlineEntry(entry));
    }
    this.outlineList.append(fragment);
    this.outlineList.scrollTop = previousScrollTop;
  }

  private updateOutlineCurrent(): void {
    if (!this.outlinePanel?.classList.contains("is-open")) return;
    const nextId = currentOutlineEntry(this.outlineEntries, this.currentPage)?.id ?? null;
    if (nextId === this.activeOutlineId) return;
    const previous = this.activeOutlineId ? this.outlineItemById.get(this.activeOutlineId) : null;
    previous?.removeClass("is-current");
    previous?.removeAttribute("aria-current");
    this.activeOutlineId = nextId;
    const current = nextId ? this.outlineItemById.get(nextId) : null;
    current?.addClass("is-current");
    current?.setAttribute("aria-current", "location");
  }

  private focusCurrentOutlineItem(): void {
    const activeId = this.activeOutlineId;
    if (!activeId || !this.outlinePanel.classList.contains("is-open")) return;
    const item = this.outlineItemById.get(activeId);
    if (!item) return;
    this.outlineList.scrollTop = centeredOutlineScrollTop(
      item.offsetTop,
      item.offsetHeight,
      this.outlineList.clientHeight,
      this.outlineList.scrollHeight,
    );
  }

  private async navigateToOutlineEntry(entry: ResolvedOutlineEntry): Promise<void> {
    const generation = this.documentGeneration;
    const document = this.pdfDocument;
    if (!document) return;
    try {
      // Entries outside the bounded background pass are validated on demand.
      // This also joins an in-flight proactive check rather than extracting the
      // same nearby pages twice when the user clicks quickly after opening.
      await this.validateOutlineEntry(entry, generation);
      if (generation !== this.documentGeneration || document !== this.pdfDocument) return;
      const pageNumber = entry.pageNumber;
      const state = this.pages.get(pageNumber);
      if (!state) return;
      const page = state.page ?? await document.getPage(pageNumber);
      if (generation !== this.documentGeneration || document !== this.pdfDocument) return;
      const viewport = page.getViewport({ scale: this.zoom });
      state.page = page;
      this.sizePage(state, viewport.width / this.zoom, viewport.height / this.zoom);
      const offset = outlineDestinationOffset(entry.destination, viewport);
      this.currentPage = pageNumber;
      this.pageInput.value = String(pageNumber);
      this.updateOutlineCurrent();
      const rootRect = this.scrollEl.getBoundingClientRect();
      const shellRect = state.shell.getBoundingClientRect();
      const toolbarBottom = this.toolbarEl.getBoundingClientRect().bottom - rootRect.top;
      const clearance = Math.max(14, toolbarBottom + 8);
      const requestedOffset = entry.heading
        ? entry.heading.topRatio * shellRect.height
        : Math.min(offset.top, shellRect.height);
      // Keep enough of the target page in view to provide context. In
      // particular, a stale XYZ destination near the bottom must not align the
      // page's last lines with the top edge and make the next page look active.
      const visiblePageContext = Math.min(
        shellRect.height,
        Math.max(180, this.scrollEl.clientHeight * .55),
      );
      const framedOffset = Math.min(
        Math.max(0, requestedOffset),
        Math.max(0, shellRect.height - visiblePageContext),
      );
      const contextAnchor = Math.max(clearance, Math.min(160, this.scrollEl.clientHeight * .18));
      const top = this.scrollEl.scrollTop + shellRect.top - rootRect.top + framedOffset - contextAnchor;
      if (this.mobileRuntime && this.outlinePanel.classList.contains("is-open")) this.toggleOutline();
      this.scrollEl.scrollTo({ top: Math.max(0, top), left: this.scrollEl.scrollLeft, behavior: "smooth" });
    } catch (error) {
      if (generation === this.documentGeneration) console.warn(`Lumen could not open PDF heading on page ${entry.pageNumber}`, error);
    }
  }

  private showThemeMenu(): void {
    const button = this.themeButton;
    if (!button) return;
    const menu = new Menu();
    for (const [value, label, icon] of [
      ["light", "Light", "sun"],
      ["sepia", "Sepia", "coffee"],
      ["dark", "Dark", "moon"],
    ] as const) {
      menu.addItem(item => item
        .setTitle(label)
        .setIcon(icon)
        .setChecked(value === this.theme)
        .onClick(() => this.setTheme(value)));
    }
    const rect = button.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, this.containerEl.ownerDocument);
  }

  private buildInspector(): void {
    const header = this.inspector.createDiv({ cls: "lumod-panel-header" });
    header.createSpan({ text: "Annotations" });
    this.annotationCount = header.createSpan({ cls: "lumod-count", text: "0" });
    // Shown only once this PDF has a sidecar note.
    this.sidecarOpenButton = iconButton("file-text", "Open sidecar note", () => void this.openExistingSidecar());
    this.sidecarOpenButton.addClass("lumod-sidecar-button");
    this.sidecarOpenButton.hidden = true;
    header.append(this.sidecarOpenButton);
    const sidecarButton = iconButton("file-down", "Export to sidecar Markdown note", () => this.chooseSidecarExport());
    sidecarButton.addClass("lumod-sidecar-button");
    header.append(sidecarButton);
    header.append(iconButton("x", "Close annotations", () => this.toggleInspector()));
    this.filterBar = new FilterBar(this.inspector.createDiv({ cls: "lumod-inspector-filters" }), {
      searchPlaceholder: "Search annotations",
      onChange: filters => {
        this.filters = filters;
        this.refreshInspector();
      },
      onEditColors: () => this.openColorNamesModal(),
    });
    if (this.mobileRuntime) {
      const query = this.filterBar.searchInput;
      query.addEventListener("focus", () => this.inspector.addClass("is-mobile-querying"));
      query.addEventListener("blur", () => {
        window.setTimeout(() => {
          if (this.containerEl.ownerDocument.activeElement !== query) this.inspector.removeClass("is-mobile-querying");
        }, 120);
      });
    }
    this.inspectorList = this.inspector.createDiv({ cls: "lumod-inspector-list" });
    this.inspectorList.addEventListener("scroll", () => {
      window.cancelAnimationFrame(this.inspectorRaf);
      this.inspectorRaf = window.requestAnimationFrame(() => this.renderInspectorWindow());
    }, { passive: true });
  }

  /** The section (top-level outline heading) a page belongs to, or "" when the PDF has no outline. */
  private sectionForPage(page: number): string {
    let title = "";
    for (const section of this.outlineSections) {
      if (section.page > page) break;
      title = section.title;
    }
    return title;
  }

  /** Refreshes the filter bar's chips (with live counts), tags and sections when any of them changed. */
  private updateFilterBar(): void {
    if (!this.filterBar) return;
    const key = `${this.index.version}\u0000${this.colorNamesVersion}\u0000${this.outlineSections.length}\u0000${this.extraColors.join()}\u0000${JSON.stringify(this.filters)}`;
    if (key === this.filterBarKey) return;
    const counts = new Map<string, number>();
    const tags = new Set<string>();
    const sections = new Set<string>();
    for (const item of this.index.logicalAll()) {
      counts.set(item.color, (counts.get(item.color) ?? 0) + 1);
      for (const tag of item.tags) tags.add(tag);
      if (this.outlineSections.length) {
        const section = this.sectionForPage(item.page);
        if (section) sections.add(section);
      }
    }
    const colors = this.knownColors(counts);
    // Drop filters whose color, tag or section no longer has any annotations.
    const filters = { ...this.filters };
    if (filters.color && !colors.includes(filters.color)) filters.color = "";
    if (filters.tag && !tags.has(filters.tag)) filters.tag = "";
    if (filters.section && !sections.has(filters.section)) filters.section = "";
    if (JSON.stringify(filters) !== JSON.stringify(this.filters)) this.filters = filters;
    this.filterBarKey = `${this.index.version}\u0000${this.colorNamesVersion}\u0000${this.outlineSections.length}\u0000${this.extraColors.join()}\u0000${JSON.stringify(this.filters)}`;
    this.filterBar.update({
      filters: this.filters,
      colors: colors.map(value => ({ value, label: colorName(value, this.colorNames), count: counts.get(value) ?? 0, named: hasCustomColorName(value, this.colorNames) })),
      tags: Array.from(tags).sort((a, b) => a.localeCompare(b)),
      sections: this.outlineSections.map(section => section.title).filter((title, index, all) => sections.has(title) && all.indexOf(title) === index),
      sectionWord: "sections",
      pageNotes: true,
      shown: this.inspectorItemCount(),
      total: this.index.logicalSize,
    });
  }

  /** The palette plus any other colours used in this PDF, in display order. */
  private knownColors(counts?: Map<string, number>): string[] {
    const used = counts ? Array.from(counts.keys()) : this.index.logicalAll().map(item => item.color);
    return Array.from(new Set<string>([...this.paletteColors(), ...used])).sort((a, b) => compareColors(a, b, this.colorNames));
  }

  /** The colors offered when marking text: the built-in five plus this PDF's additions. */
  private paletteColors(): string[] {
    return [...MARK_COLORS, ...this.extraColors];
  }

  openColorNamesModal(): void {
    if (!this.bundle || !this.bundleFile) return;
    const used = new Set(this.index.logicalAll().map(item => item.color.toLowerCase()));
    new HighlightColorsModal(this.app, {
      subject: this.bundleFile.name,
      colors: this.knownColors(),
      extras: this.extraColors,
      used,
      names: this.colorNames,
      onSave: (names, extras, recolor) => this.setPalette(names, extras, recolor),
    }).open();
  }

  /** Save names and added colors; `recolor` maps a changed added color to its new value. */
  private async setPalette(names: ColorNames, extras: string[], recolor: Map<string, string>): Promise<void> {
    if (!this.bundle) return;
    await this.bundle.repository.saveExtraColors(extras);
    await this.bundle.repository.saveColorNames(names);
    this.extraColors = extras;
    if (recolor.size) {
      const now = Date.now();
      const pages = new Set<number>();
      for (const item of this.index.all()) {
        const next = recolor.get(item.color.toLowerCase());
        if (!next) continue;
        const updated = { ...item, color: next, updatedAt: now };
        this.index.put(updated);
        this.bundle.repository.queue({ op: "put", annotation: updated });
        pages.add(item.page);
      }
      for (const page of pages) this.renderMarks(page);
      this.colorOrder = this.colorOrder.map(color => recolor.get(color) ?? color);
      await this.bundle.repository.saveColorOrder(this.colorOrder);
    }
    this.colorNames = names;
    this.colorNamesVersion++;
    this.filterBarKey = "";
    this.refreshInspector();
    this.scheduleSidecarSync();
  }

  private async buildPages(generation: number): Promise<void> {
    if (!this.pdfDocument || generation !== this.documentGeneration) return;
    const first = await this.pdfDocument.getPage(1);
    if (generation !== this.documentGeneration) return;
    const firstViewport = first.getViewport({ scale: 1 });
    this.baselineWidth = firstViewport.width;
    this.baselineHeight = firstViewport.height;
    if (this.mobileRuntime && this.mobileFitMode) {
      this.zoom = this.mobileFitZoom();
      this.rootEl.style.setProperty("--lumod-zoom", String(this.zoom));
      this.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    }
    this.pagesEl.style.setProperty("--lumod-page-width", `${this.baselineWidth}px`);
    this.pagesEl.style.setProperty("--lumod-page-height", `${this.baselineHeight}px`);
    const pageCount = this.pdfDocument.numPages;
    this.pageTotal.textContent = String(pageCount);
    this.observer = new IntersectionObserver(entries => {
      if (generation !== this.documentGeneration) return;
      for (const entry of entries) {
        const state = this.pages.get(Number((entry.target as HTMLElement).dataset.page));
        if (!state) continue;
        if (entry.isIntersecting) {
          state.wanted = true;
          state.visibleRatio = entry.intersectionRatio;
          if (state.unmountTimer) window.clearTimeout(state.unmountTimer);
          this.schedulePageMount(state);
        } else {
          state.wanted = false;
          state.visibleRatio = 0;
          this.cancelPendingTextLayer(state);
          if (state.rendering) this.cancelPageRender(state);
          if (state.mounted) {
            state.unmountTimer = window.setTimeout(() => this.unmountIfFar(state), PAGE_UNMOUNT_DELAY_MS);
          }
        }
      }
      this.pumpPageMounts();
    }, { root: this.scrollEl, rootMargin: this.mobileRuntime ? "180px 0px 180px" : "360px 0px 360px", threshold: [0.01, 0.5] });

    const pageBatchSize = this.mobileRuntime ? MOBILE_PAGE_BUILD_BATCH : PAGE_BUILD_BATCH;
    let fragment = createFragment();
    const batch: HTMLElement[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      if (generation !== this.documentGeneration) return;
      const shell = createDiv({ cls: "lumod-page" });
      shell.dataset.page = String(pageNumber);
      const state: PageState = {
        pageNumber, shell, stage: null, canvasHost: null, searchHost: null, textHost: null, markHost: null,
        mounted: false, rendering: false, canvasReady: false, canvasDetailReady: false,
        textReady: false, textRendering: false, wanted: false, visibleRatio: 0,
        renderedPixelRatio: 0, renderGeneration: 0, textGeneration: 0, markGeneration: 0,
      };
      this.pages.set(pageNumber, state);
      fragment.append(shell);
      batch.push(shell);
      if (batch.length >= pageBatchSize || pageNumber === pageCount) {
        this.pagesEl.append(fragment);
        for (const page of batch) this.observer.observe(page);
        fragment = createFragment();
        batch.length = 0;
        await new Promise<void>(resolve => window.setTimeout(resolve, 0));
        if (generation !== this.documentGeneration) return;
      }
    }
  }

  private sizePage(state: PageState, width: number, height: number): void {
    state.shell.style.setProperty("--lumod-page-width", `${width}px`);
    state.shell.style.setProperty("--lumod-page-height", `${height}px`);
  }

  private pageStateFromEvent(event: Event): PageState | null {
    const target = event.target instanceof Element ? event.target : null;
    const shell = target?.closest<HTMLElement>(".lumod-page");
    return shell ? this.pages.get(Number(shell.dataset.page)) ?? null : null;
  }

  private ensurePageLayers(state: PageState): void {
    if (state.stage) return;
    state.stage = state.shell.createDiv({ cls: "lumod-page-stage" });
    state.canvasHost = state.stage.createDiv({ cls: "lumod-canvas-layer" });
    state.searchHost = state.stage.createDiv({ cls: "lumod-search-layer" });
    state.textHost = state.stage.createDiv({ cls: "lumod-text-layer" });
    state.markHost = state.stage.createDiv({ cls: "lumod-mark-layer" });
  }

  private releasePageLayers(state: PageState): void {
    state.shell.querySelectorAll("canvas").forEach(canvas => {
      canvas.width = 0;
      canvas.height = 0;
    });
    state.shell.empty();
    state.stage = null;
    state.canvasHost = null;
    state.searchHost = null;
    state.textHost = null;
    state.markHost = null;
    state.searchTextRuns = undefined;
  }

  private schedulePageMount(state: PageState): void {
    if (state.rendering || this.queuedPageMounts.has(state) || !this.pageNeedsCanvasWork(state)) {
      if (!this.isScrolling && state.canvasReady) this.scheduleTextLayer(state);
      return;
    }
    this.queuedPageMounts.add(state);
    this.pendingPageMounts.push(state);
    this.pumpPageMounts();
  }

  private pageNeedsCanvasWork(state: PageState): boolean {
    if (this.mobileSuspended || this.isScrolling || performance.now() < this.pagePreviewReadyAt) return false;
    return !state.canvasReady
      || (!this.isScrolling && performance.now() >= this.pageDetailReadyAt && !state.canvasDetailReady);
  }

  private pumpPageMounts(): void {
    while (this.activePageMounts < MAX_CONCURRENT_PAGE_MOUNTS && this.pendingPageMounts.length) {
      let bestIndex = -1;
      let bestPriority = Number.POSITIVE_INFINITY;
      for (let index = 0; index < this.pendingPageMounts.length; index++) {
        const candidate = this.pendingPageMounts[index];
        if (!candidate.wanted || candidate.rendering || !this.pageNeedsCanvasWork(candidate)) continue;
        const delta = candidate.pageNumber - this.currentPage;
        const behind = (this.scrollDirection > 0 && delta < 0) || (this.scrollDirection < 0 && delta > 0);
        const priority = Math.abs(delta) * 10 + (behind ? 4 : 0) - candidate.visibleRatio * 20;
        if (priority < bestPriority) {
          bestPriority = priority;
          bestIndex = index;
        }
      }
      if (bestIndex < 0) {
        for (const stale of this.pendingPageMounts) this.queuedPageMounts.delete(stale);
        this.pendingPageMounts.length = 0;
        return;
      }
      const [state] = this.pendingPageMounts.splice(bestIndex, 1);
      this.queuedPageMounts.delete(state);
      if (!state.wanted || state.rendering || !this.pdfDocument || !this.pageNeedsCanvasWork(state)) continue;
      this.activePageMounts++;
      void this.mountPage(state).catch(error => {
        if (errorName(error) !== "RenderingCancelledException") {
          console.warn(`Lumen could not render PDF page ${state.pageNumber}`, error);
        }
      }).finally(() => {
        this.activePageMounts--;
        this.pumpPageMounts();
      });
    }
  }

  private async mountPage(state: PageState, force = false): Promise<void> {
    if (!this.pdfDocument || this.mobileSuspended || state.rendering || (!force && !state.wanted)) return;
    if (!force && !this.pageNeedsCanvasWork(state)) {
      if (!this.isScrolling) this.scheduleTextLayer(state);
      return;
    }
    state.rendering = true;
    state.mounted = true;
    this.mountedPages.add(state);
    this.ensurePageLayers(state);
    const canvasHost = state.canvasHost;
    if (!canvasHost) {
      state.rendering = false;
      return;
    }
    const generation = ++state.renderGeneration;
    try {
      const page = state.page ?? await this.pdfDocument.getPage(state.pageNumber);
      if (this.mobileSuspended || !state.mounted || generation !== state.renderGeneration || (!force && !state.wanted)) return;
      state.page = page;
      if (!force && !this.pageNeedsCanvasWork(state)) return;
      const cssViewport = page.getViewport({ scale: this.zoom });
      this.sizePage(state, cssViewport.width / this.zoom, cssViewport.height / this.zoom);
      const fullDetail = force || (!this.isScrolling && performance.now() >= this.pageDetailReadyAt);
      const deviceDpr = Math.max(1, window.devicePixelRatio || 1);
      const requestedDpr = fullDetail ? deviceDpr : Math.min(deviceDpr, SCROLL_PREVIEW_DPR);
      const desiredPixels = cssViewport.width * cssViewport.height * requestedDpr * requestedDpr;
      const canvasPixelLimit = this.mobileRuntime ? MOBILE_MAX_CANVAS_PIXELS : MAX_CANVAS_PIXELS;
      const pixelFactor = desiredPixels > canvasPixelLimit ? Math.sqrt(canvasPixelLimit / desiredPixels) : 1;
      const targetPixelRatio = requestedDpr * pixelFactor;
      if (state.canvasReady && state.renderedPixelRatio >= targetPixelRatio * .98) {
        state.canvasDetailReady ||= fullDetail;
        return;
      }
      const renderViewport = page.getViewport({ scale: this.zoom * targetPixelRatio });
      const canvas = createEl("canvas");
      canvas.width = Math.max(1, Math.floor(renderViewport.width));
      canvas.height = Math.max(1, Math.floor(renderViewport.height));
      canvas.style.width = `${cssViewport.width}px`;
      canvas.style.height = `${cssViewport.height}px`;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Canvas 2D context is unavailable");
      const hadReadyCanvas = state.canvasReady;
      if (!hadReadyCanvas) canvasHost.replaceChildren(canvas);
      const renderTask = page.render({ canvasContext: context, viewport: renderViewport });
      state.renderTask = renderTask;
      renderTask.onContinue = (resume: () => void) => {
        if (!state.mounted || generation !== state.renderGeneration || (!force && !state.wanted)) {
          renderTask.cancel();
          return;
        }
        window.requestAnimationFrame(() => {
          if (state.mounted && generation === state.renderGeneration && (force || state.wanted)) resume();
          else renderTask.cancel();
        });
      };
      let rendered = false;
      try {
        await renderTask.promise;
        rendered = true;
      } catch (error) {
        if (errorName(error) !== "RenderingCancelledException") throw error;
      } finally {
        if (state.renderTask === renderTask) state.renderTask = undefined;
      }
      if (!rendered || !state.mounted || generation !== state.renderGeneration || (!force && !state.wanted)) {
        if (!hadReadyCanvas) {
          canvas.width = 0;
          canvas.height = 0;
          canvas.remove();
          state.canvasReady = false;
        }
        return;
      }
      if (hadReadyCanvas) canvasHost.replaceChildren(canvas);
      state.canvasReady = true;
      state.canvasDetailReady = fullDetail;
      state.renderedPixelRatio = targetPixelRatio;
      this.renderSearchMarks(state.pageNumber);
      this.renderMarks(state.pageNumber);
    } finally {
      state.rendering = false;
      if (state.wanted && generation !== state.renderGeneration) this.schedulePageMount(state);
      if (!this.isScrolling && state.canvasReady && (force || state.wanted)) this.scheduleTextLayer(state);
    }
  }

  private scheduleTextLayer(state: PageState): void {
    if (this.mobileSuspended || this.isScrolling || !state.wanted || !state.mounted || !state.canvasReady || state.textReady || state.textRendering || state.textTimer) return;
    if (!this.isPageActuallyVisible(state)) return;
    const remainingDetailDelay = Math.max(0, this.pageDetailReadyAt - performance.now());
    state.textTimer = window.setTimeout(() => {
      state.textTimer = undefined;
      void this.renderTextLayer(state);
    }, Math.ceil(remainingDetailDelay) + TEXT_LAYER_IDLE_DELAY_MS);
  }

  private isPageActuallyVisible(state: PageState): boolean {
    const pageRect = state.shell.getBoundingClientRect();
    const rootRect = this.scrollEl.getBoundingClientRect();
    return pageRect.bottom > rootRect.top && pageRect.top < rootRect.bottom;
  }

  private async renderTextLayer(state: PageState): Promise<void> {
    if (this.mobileSuspended || this.isScrolling || !state.wanted || !state.mounted || !state.page || !state.textHost || state.textReady || state.textRendering) return;
    const generation = ++state.textGeneration;
    state.textRendering = true;
    const textHost = state.textHost;
    try {
      const page = state.page;
      const cssViewport = page.getViewport({ scale: this.zoom });
      const textContent = await page.getTextContent();
      if (this.isScrolling || !state.wanted || !state.mounted || generation !== state.textGeneration) return;
      // TextLayer positions glyph runs as percentages but deliberately leaves
      // font sizes and its own dimensions in terms of PDF.js's scale variable.
      // Without this value the invisible selection layer stayed near its
      // browser-default size, so caret offsets and quotes changed with zoom and
      // no longer matched the visible canvas text.
      textHost.style.setProperty("--scale-factor", String(cssViewport.scale));
      textHost.empty();
      const { TextLayer } = await import("pdfjs-dist/build/pdf.mjs");
      const textLayer = new TextLayer({
        textContentSource: textContent,
        container: textHost,
        viewport: cssViewport,
      });
      state.textTask = textLayer;
      try {
        await textLayer.render();
        if (!this.isScrolling && state.wanted && state.mounted && generation === state.textGeneration) {
          state.searchTextRuns = this.buildSearchTextRuns(textLayer);
          state.textReady = true;
          // Initial search marks use cheap PDF-item estimates so searching a
          // large document never builds every text layer. Once a visible page
          // has its normal selectable layer, replace those estimates with
          // exact DOM Range geometry for proportional fonts and every zoom.
          this.renderSearchMarks(state.pageNumber);
        }
      } finally {
        if (state.textTask === textLayer) state.textTask = undefined;
      }
    } catch { /* malformed or cancelled text layers should not block the page */ }
    finally {
      state.textRendering = false;
      if (!this.isScrolling && state.wanted && !state.textReady && generation !== state.textGeneration) {
        this.scheduleTextLayer(state);
      }
    }
  }

  private cancelPendingTextLayer(state: PageState): void {
    if (state.textTimer) window.clearTimeout(state.textTimer);
    state.textTimer = undefined;
    if (!state.textRendering) return;
    state.textGeneration++;
    state.textTask?.cancel?.();
    state.textTask = undefined;
    state.textReady = false;
    state.searchTextRuns = undefined;
    state.textHost?.empty();
  }

  private buildSearchTextRuns(textLayer: TextLayer): SearchTextRun[] {
    const elements = textLayer.textDivs;
    const sourceItems = textLayer.textContentItemsStr;
    if (!elements.length || !sourceItems.length) return [];
    const runs: SearchTextRun[] = [];
    let documentOffset = 0;
    const count = Math.min(elements.length, sourceItems.length);
    for (let index = 0; index < count; index++) {
      const source = normalizeSearchText(sourceItems[index] ?? "");
      if (!source.text) continue;
      if (documentOffset) documentOffset++;
      const start = documentOffset;
      documentOffset += source.text.length;
      const element = elements[index];
      if (!element || !element.isConnected) continue;
      const rendered = normalizeSearchText(element.textContent ?? "");
      if (rendered.text !== source.text) continue;
      runs.push({
        start,
        end: documentOffset,
        element,
        charStarts: rendered.charStarts,
        charEnds: rendered.charEnds,
      });
    }
    return runs;
  }

  private cancelPageRender(state: PageState): void {
    if (!state.renderTask) return;
    state.renderGeneration++;
    state.renderTask.cancel?.();
    state.renderTask = undefined;
  }

  private unmountIfFar(state: PageState): void {
    if (state.wanted || !state.mounted) return;
    this.cancelPageRender(state);
    this.cancelPendingTextLayer(state);
    try { state.page?.cleanup?.(); } catch { /* page resources may already be released */ }
    state.page = undefined;
    state.renderGeneration++;
    state.textGeneration++;
    state.markGeneration++;
    if (state.markFrame) window.cancelAnimationFrame(state.markFrame);
    this.releasePageLayers(state);
    state.markHitGrid = undefined;
    state.markWideHits = undefined;
    state.mounted = false;
    state.canvasReady = false;
    state.canvasDetailReady = false;
    state.textReady = false;
    state.renderedPixelRatio = 0;
    this.mountedPages.delete(state);
  }

  private async setZoom(value: number, preserveMobileFit = false): Promise<void> {
    if (this.mobileRuntime && !preserveMobileFit) this.mobileFitMode = false;
    const rounded = this.mobileRuntime ? Math.round(value * 20) / 20 : Math.round(value * 4) / 4;
    this.zoom = clamp(rounded, this.minimumZoom(), 4);
    this.rootEl.style.setProperty("--lumod-zoom", String(this.zoom));
    this.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    for (const state of Array.from(this.mountedPages)) {
      this.cancelPageRender(state);
      this.cancelPendingTextLayer(state);
      try { state.page?.cleanup?.(); } catch { /* page resources may already be released */ }
      state.renderGeneration++;
      state.textGeneration++;
      state.markGeneration++;
      if (state.markFrame) window.cancelAnimationFrame(state.markFrame);
      this.releasePageLayers(state);
      state.mounted = false;
      state.rendering = false;
      state.canvasReady = false;
      state.canvasDetailReady = false;
      state.textReady = false;
      state.renderedPixelRatio = 0;
      this.mountedPages.delete(state);
      if (state.wanted) this.schedulePageMount(state);
    }
    this.pumpPageMounts();
  }

  setTheme(theme: PdfTheme): void {
    const changed = this.theme !== theme;
    this.theme = theme;
    const appAccent = this.getAppAccentColor();
    if (appAccent) this.rootEl.style.setProperty("--lumod-accent", appAccent);
    this.applyThemeClasses(this.rootEl);
    if (this.themeButton) {
      this.themeButton.dataset.theme = theme;
      this.themeButton.setAttribute("aria-label", `PDF theme: ${theme}`);
      setIcon(this.themeButton, theme === "light" ? "sun" : theme === "sepia" ? "coffee" : "moon");
    }
    this.syncDetachedTheme(this.selectionPalette);
    this.syncDetachedTheme(this.editor);
    if (changed) this.onThemeChange?.(theme);
  }

  /**
   * `pdf-theme-*` styles the pages. Obsidian's own `theme-dark`/`theme-light`
   * classes give the plugin's panels that palette; with the "pdf" interface
   * theme they follow the PDF theme, as in the original plugin.
   */
  private applyThemeClasses(element: HTMLElement): void {
    element.classList.remove(...THEME_CLASSES);
    element.classList.add(`pdf-theme-${this.theme}`);
    const ui = this.interfaceTheme();
    if (ui === "pdf") element.classList.add("lumod-ui-follow", `theme-${this.theme}`);
    else element.classList.add(`theme-${ui}`);
  }

  /** Re-apply the interface theme after the setting changes. */
  refreshInterfaceTheme(): void {
    if (this.rootEl) this.applyThemeClasses(this.rootEl);
    this.syncDetachedTheme(this.selectionPalette);
    this.syncDetachedTheme(this.editor);
  }

  private syncDetachedTheme(surface: HTMLElement | null): void {
    if (!surface) return;
    this.applyThemeClasses(surface);
    const appAccent = this.getAppAccentColor();
    if (appAccent) surface.style.setProperty("--lumod-accent", appAccent);
  }

  private detachedDocument(): Document {
    return this.mobileRuntime ? this.containerEl.ownerDocument : document;
  }

  private prepareDetachedSurface(surface: HTMLElement): void {
    this.syncDetachedTheme(surface);
    if (!this.mobileRuntime) return;
    surface.addClass("is-mobile-surface");
    this.updateDetachedMobileSurface(surface);
  }

  private updateDetachedMobileSurface(surface: HTMLElement): void {
    for (const property of [
      "--lumod-mobile-viewport-top",
      "--lumod-mobile-viewport-center",
      "--lumod-mobile-viewport-height",
      "--lumod-mobile-keyboard-offset",
      "--lumod-mobile-keyboard-extra-height",
    ]) {
      const value = this.rootEl?.style.getPropertyValue(property);
      if (value) surface.style.setProperty(property, value);
    }
    surface.classList.toggle("has-mobile-keyboard", this.rootEl?.classList.contains("has-mobile-keyboard") ?? false);
  }

  private startMobileKeyboardProbe(): void {
    if (!this.mobileRuntime) return;
    window.clearTimeout(this.mobileKeyboardProbeTimer);
    this.mobileKeyboardProbeCount = 0;
    const probe = () => {
      this.mobileKeyboardProbeTimer = 0;
      this.updateMobileViewportMetrics();
      if (++this.mobileKeyboardProbeCount >= 12) return;
      this.mobileKeyboardProbeTimer = window.setTimeout(probe, 60);
    };
    probe();
  }

  private scheduleMobileViewportUpdate(delay = 72): void {
    if (!this.mobileRuntime) return;
    window.clearTimeout(this.mobileResizeTimer);
    this.mobileResizeTimer = window.setTimeout(() => {
      this.mobileResizeTimer = 0;
      const width = this.rootEl?.clientWidth ?? 0;
      const layoutWidthChanged = this.mobileLayoutWidth > 0 && width > 0
        && Math.abs(width - this.mobileLayoutWidth) >= 48;
      if (width > 0) this.mobileLayoutWidth = width;
      this.updateMobileViewportMetrics();
      // Opening the software keyboard fires resize events in mobile WebViews.
      // Re-rendering a fitted PDF during that animation causes the document to
      // jump or temporarily disappear, so only refit after a real width change
      // such as rotation or split-view resizing.
      if (!layoutWidthChanged || !this.mobileFitMode || !this.pdfDocument) return;
      const fit = this.mobileFitZoom();
      if (Math.abs(fit - this.zoom) >= .01) void this.setZoom(fit, true);
    }, delay);
  }

  private updateMobileViewportMetrics(): void {
    if (!this.mobileRuntime || !this.rootEl?.isConnected) return;
    const doc = this.containerEl.ownerDocument;
    const viewWindow = doc.defaultView;
    const viewport = viewWindow?.visualViewport;
    const viewportWidth = viewport?.width ?? viewWindow?.innerWidth ?? this.rootEl.clientWidth;
    const reportedViewportHeight = viewport?.height ?? viewWindow?.innerHeight ?? this.rootEl.clientHeight;
    const viewportTop = viewport?.offsetTop ?? 0;
    if (!this.mobileViewportBaselineWidth
      || Math.abs(viewportWidth - this.mobileViewportBaselineWidth) >= 80) {
      this.mobileViewportBaselineWidth = viewportWidth;
      this.mobileViewportBaselineHeight = reportedViewportHeight;
      this.mobilePanelHeight = 0;
      this.rootEl.style.removeProperty("--lumod-mobile-panel-height");
    } else {
      this.mobileViewportBaselineHeight = Math.max(this.mobileViewportBaselineHeight, reportedViewportHeight);
    }
    const platformMetrics = Platform as typeof Platform & ObsidianMobilePlatformMetrics;
    const nativeKeyboardVisible = platformMetrics.mobileSoftKeyboardVisible === true;
    const nativeDeviceHeight = Number(platformMetrics.mobileDeviceHeight) || 0;
    const nativeKeyboardHeight = Number(platformMetrics.mobileKeyboardHeight) || 0;
    const viewportReduced = this.mobileViewportBaselineHeight - reportedViewportHeight >= 80;
    // An input can stay focused after Android dismisses the keyboard. Focus
    // alone must not keep the panel in its keyboard position.
    const keyboardOpen = nativeKeyboardVisible || viewportReduced;
    let viewportHeight = reportedViewportHeight;
    const nativeVisibleHeight = nativeDeviceHeight - nativeKeyboardHeight;
    const nativeMetricsUsable = nativeKeyboardVisible
      && nativeKeyboardHeight > 80
      && nativeVisibleHeight >= 180
      && nativeDeviceHeight <= Math.max(this.mobileViewportBaselineHeight, reportedViewportHeight) * 1.6;
    if (nativeMetricsUsable) viewportHeight = Math.min(viewportHeight, nativeVisibleHeight);
    else if (nativeKeyboardVisible && !viewportReduced) {
      // Older mobile shells expose only the keyboard-visible flag. Reserve a
      // conservative keyboard region instead of allowing fixed panels to sit
      // underneath an overlaying native keyboard.
      viewportHeight = Math.min(viewportHeight, Math.max(220, this.mobileViewportBaselineHeight * .56));
    }
    const rootRect = this.rootEl.getBoundingClientRect();
    if (!keyboardOpen && !this.mobilePanelHeight && this.searchPanel?.isConnected) {
      const measured = Number.parseFloat(getComputedStyle(this.searchPanel).height);
      if (measured > 0) {
        this.mobilePanelHeight = measured;
        this.rootEl.style.setProperty("--lumod-mobile-panel-height", `${Math.round(measured)}px`);
      }
    }
    const layoutHeight = Math.max(viewWindow?.innerHeight ?? 0, doc.documentElement.clientHeight, rootRect.bottom);
    const keyboardOffset = keyboardOpen ? Math.max(0, layoutHeight - viewportTop - viewportHeight) : 0;
    // Some Android WebViews resize the Obsidian leaf itself to the visible
    // keyboard viewport. Keep the reader surface full-height in that case so
    // the PDF does not expose the app's black body background beneath it.
    // When the host already remains full-height (overlay keyboards), this is
    // zero and the existing geometry is untouched.
    const previousKeyboardExtra = Number.parseFloat(
      this.rootEl.style.getPropertyValue("--lumod-mobile-keyboard-extra-height"),
    ) || 0;
    const hostCollapsedForKeyboard = keyboardOpen && (previousKeyboardExtra > 0 || (rootRect.height > 0
      && layoutHeight - rootRect.height >= 100));
    const keyboardExtraHeight = hostCollapsedForKeyboard ? keyboardOffset : 0;
    const viewportCenter = viewportTop + viewportHeight / 2;
    this.rootEl.classList.toggle("has-mobile-keyboard", keyboardOpen);
    this.rootEl.style.setProperty("--lumod-mobile-viewport-top", `${Math.round(viewportTop)}px`);
    this.rootEl.style.setProperty("--lumod-mobile-viewport-center", `${Math.round(viewportCenter)}px`);
    this.rootEl.style.setProperty("--lumod-mobile-viewport-height", `${Math.round(viewportHeight)}px`);
    this.rootEl.style.setProperty("--lumod-mobile-keyboard-offset", `${Math.round(keyboardOffset)}px`);
    this.rootEl.style.setProperty("--lumod-mobile-keyboard-extra-height", `${Math.round(keyboardExtraHeight)}px`);
    this.updateDetachedMobileSurface(this.selectionPalette ?? this.editor ?? this.rootEl);
    if (this.selectionPalette && this.editor) this.updateDetachedMobileSurface(this.editor);
    this.editor?.classList.toggle("has-mobile-keyboard", keyboardOpen);
    window.requestAnimationFrame(() => this.ensureMobileFocusedControlVisible());
  }

  private ensureMobileFocusedControlVisible(): void {
    if (!this.mobileRuntime) return;
    const doc = this.containerEl.ownerDocument;
    const active = doc.activeElement;
    if (!(active instanceof HTMLElement)) return;
    const scroller = active.closest<HTMLElement>(".lumod-mark-editor.is-mobile-surface, .lumod-inspector-detail");
    if (!scroller) return;
    const controlRect = active.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const topLimit = scrollerRect.top + 12;
    const bottomLimit = scrollerRect.bottom - 12;
    if (controlRect.bottom > bottomLimit) scroller.scrollTop += controlRect.bottom - bottomLimit;
    else if (controlRect.top < topLimit) scroller.scrollTop -= topLimit - controlRect.top;
  }

  private mobileFitZoom(): number {
    if (!this.mobileRuntime || !this.baselineWidth) return 1.25;
    const scrollWidth = this.scrollEl?.clientWidth || this.rootEl?.clientWidth || this.contentEl.clientWidth || 320;
    const scrollStyle = this.scrollEl ? getComputedStyle(this.scrollEl) : null;
    const horizontalPadding = (Number.parseFloat(scrollStyle?.paddingLeft ?? "0") || 0)
      + (Number.parseFloat(scrollStyle?.paddingRight ?? "0") || 0);
    const availableWidth = Math.max(220, scrollWidth - horizontalPadding);
    return clamp(Math.floor((availableWidth / this.baselineWidth) * 20) / 20, this.minimumZoom(), 2);
  }

  private handleMobileVisibilityChange(): void {
    if (!this.mobileRuntime) return;
    const hidden = this.containerEl.ownerDocument.visibilityState === "hidden";
    if (hidden) {
      this.mobileSuspended = true;
      this.searchGeneration++;
      window.clearTimeout(this.selectionChangeTimer);
      this.selectionChangeTimer = 0;
      this.cancelMobileLongPress();
      for (const state of this.mountedPages) {
        this.cancelPageRender(state);
        this.cancelPendingTextLayer(state);
      }
      if (this.bundle) void this.bundle.repository.flushJournal().catch(error => {
        console.error("Lumen could not flush annotations while the mobile app was backgrounded", error);
      });
      return;
    }
    this.mobileSuspended = false;
    this.updateMobileViewportMetrics();
    this.pagePreviewReadyAt = 0;
    this.pageDetailReadyAt = performance.now() + PAGE_DETAIL_DELAY_MS;
    window.clearTimeout(this.pageDetailTimer);
    this.pageDetailTimer = window.setTimeout(() => this.finishPageDetails(), PAGE_DETAIL_DELAY_MS);
    for (const state of this.pages.values()) if (state.wanted) this.schedulePageMount(state);
    this.pumpPageMounts();
    if (this.searchPanel?.classList.contains("is-open") && this.searchInput.value.trim().length >= 2) {
      void this.runSearch(this.searchInput.value);
    }
  }

  private async writeClipboard(value: string): Promise<void> {
    if (!this.mobileRuntime) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const doc = this.detachedDocument();
    const clipboard = doc.defaultView?.navigator.clipboard ?? navigator.clipboard;
    try {
      if (!clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await clipboard.writeText(value);
      return;
    } catch (clipboardError) {
      const input = doc.body.createEl("textarea", { attr: { "aria-hidden": "true" } });
      input.value = value;
      input.addClass("lumod-clipboard-proxy");
      input.select();
      input.setSelectionRange(0, input.value.length);
      // execCommand remains the only synchronous copy fallback in older
      // Capacitor WebViews when the modern Clipboard API is unavailable.
      const legacyCopy: unknown = Reflect.get(doc, "execCommand");
      const copied = typeof legacyCopy === "function" && Boolean(legacyCopy.call(doc, "copy"));
      input.remove();
      if (!copied) throw clipboardError;
    }
  }

  private getAppAccentColor(): string {
    // Reading a custom property returns its unresolved var() expression. Resolve
    // it on a neutral probe before PDF theme classes can replace its HSL inputs.
    const doc = this.mobileRuntime ? this.containerEl.ownerDocument : document;
    const probe = doc.body.createSpan({ cls: "lumod-accent-probe" });
    probe.setCssProps({ color: "var(--interactive-accent)" });
    const accent = this.mobileRuntime
      ? doc.defaultView?.getComputedStyle(probe).color ?? ""
      : getComputedStyle(probe).color;
    probe.remove();
    return accent;
  }

  private updateCurrentPage(): void {
    if (!this.pdfDocument) return;
    // Treat the upper portion of the viewport as the reader's page-change
    // boundary. A fixed 24px boundary made the outgoing page stay current
    // until it was almost completely gone; this responsive, bounded anchor
    // lets the incoming page take over once it reaches the main reading area.
    const viewportOffset = clamp(
      this.scrollEl.clientHeight * CURRENT_PAGE_VIEWPORT_FRACTION,
      CURRENT_PAGE_MIN_OFFSET,
      CURRENT_PAGE_MAX_OFFSET,
    );
    const target = this.scrollEl.scrollTop + viewportOffset;
    let low = 1;
    let high = this.pdfDocument.numPages;
    let bestPage = 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const shell = this.pages.get(middle)?.shell;
      if (!shell) break;
      if (shell.offsetTop <= target) {
        bestPage = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    this.currentPage = bestPage;
    this.pageInput.value = String(bestPage);
    this.updateOutlineCurrent();
  }

  private handleScrollActivity(): void {
    window.clearTimeout(this.pagePreviewTimer);
    this.pagePreviewTimer = 0;
    this.pagePreviewReadyAt = Number.POSITIVE_INFINITY;
    window.clearTimeout(this.pageDetailTimer);
    this.pageDetailTimer = 0;
    this.pageDetailReadyAt = Number.POSITIVE_INFINITY;
    const nextScrollTop = this.scrollEl.scrollTop;
    if (nextScrollTop !== this.lastScrollTop) this.scrollDirection = nextScrollTop > this.lastScrollTop ? 1 : -1;
    this.lastScrollTop = nextScrollTop;
    if (!this.isScrolling) {
      this.isScrolling = true;
      for (const state of this.mountedPages) {
        this.cancelPendingTextLayer(state);
        if (state.rendering) this.cancelPageRender(state);
      }
    }
    window.clearTimeout(this.scrollIdleTimer);
    this.scrollIdleTimer = window.setTimeout(() => this.finishScrollActivity(), SCROLL_IDLE_DELAY_MS);
  }

  private finishScrollActivity(): void {
    this.scrollIdleTimer = 0;
    this.isScrolling = false;
    this.pagePreviewReadyAt = performance.now() + PAGE_PREVIEW_DELAY_MS;
    this.pageDetailReadyAt = performance.now() + PAGE_DETAIL_DELAY_MS;
    this.updateCurrentPage();
    this.pagePreviewTimer = window.setTimeout(() => this.finishPagePreviews(), PAGE_PREVIEW_DELAY_MS);
    this.pageDetailTimer = window.setTimeout(() => this.finishPageDetails(), PAGE_DETAIL_DELAY_MS);
  }

  private finishPagePreviews(): void {
    this.pagePreviewTimer = 0;
    if (this.isScrolling) return;
    this.pagePreviewReadyAt = 0;
    const wanted = Array.from(this.pages.values())
      .filter(state => state.wanted)
      .sort((left, right) => Math.abs(left.pageNumber - this.currentPage) - Math.abs(right.pageNumber - this.currentPage));
    for (const state of wanted) this.schedulePageMount(state);
    this.pumpPageMounts();
  }

  private finishPageDetails(): void {
    this.pageDetailTimer = 0;
    if (this.isScrolling) return;
    this.pageDetailReadyAt = 0;
    const wanted = Array.from(this.pages.values())
      .filter(state => state.wanted)
      .sort((left, right) => Math.abs(left.pageNumber - this.currentPage) - Math.abs(right.pageNumber - this.currentPage));
    for (const state of wanted) {
      this.schedulePageMount(state);
      this.scheduleTextLayer(state);
    }
    this.pumpPageMounts();
  }

  private goToPage(page: number, behavior: ScrollBehavior = "smooth", yRatio?: number): void {
    if (!this.pdfDocument) return;
    const target = clamp(Math.round(page), 1, this.pdfDocument.numPages);
    const shell = this.pages.get(target)?.shell;
    if (!shell) return;
    this.currentPage = target;
    this.pageInput.value = String(target);
    this.updateOutlineCurrent();
    const rootRect = this.scrollEl.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const offset = yRatio === undefined
      ? 14
      : Math.max(14, Math.min(160, this.scrollEl.clientHeight * .2)) - clamp(yRatio, 0, 1) * shellRect.height;
    const targetTop = this.scrollEl.scrollTop + shellRect.top - rootRect.top - offset;
    this.scrollEl.scrollTo({ top: Math.max(0, targetTop), behavior });
  }

  private captureSelection(clientX?: number, clientY?: number): void {
    const nativeSelection = this.mobileRuntime
      ? this.containerEl.ownerDocument.defaultView?.getSelection() ?? null
      : window.getSelection();
    if (!nativeSelection || nativeSelection.isCollapsed || !nativeSelection.rangeCount) return;
    const range = nativeSelection.getRangeAt(0).cloneRange();
    if (this.mobileRuntime && !this.selectionRangeBelongsToReader(range)) return;
    const selected = this.selectedTextLayerRects(range);
    const quote = selected.quote.replace(/\s+/g, " ").trim();
    if (!quote) return;
    // PDF.js can represent punctuation and narrow glyphs as sub-pixel or even
    // zero-width boundary rectangles. Discarding those anchors made the saved
    // quote include characters that the visible mark did not. Keep finite line
    // anchors here; coalescing below absorbs adjacent anchors and removes any
    // standalone zero-width caret/newline rectangles.
    const rects = selected.rects.filter(rect => Number.isFinite(rect.left)
      && Number.isFinite(rect.top)
      && Number.isFinite(rect.width)
      && Number.isFinite(rect.height)
      && rect.width >= 0
      && rect.height > 0);
    if (!rects.length) return;
    const byPage = new Map<number, NormalizedRect[]>();
    const [firstPage, lastPage] = this.pageRangeForClientRects(rects);
    for (let pageNumber = firstPage; pageNumber <= lastPage; pageNumber++) {
      const state = this.pages.get(pageNumber);
      if (!state?.stage) continue;
      const pageRect = state.stage.getBoundingClientRect();
      const normalized: NormalizedRect[] = [];
      for (const rect of rects) {
        const left = Math.max(rect.left, pageRect.left);
        const right = Math.min(rect.right, pageRect.right);
        const top = Math.max(rect.top, pageRect.top);
        const bottom = Math.min(rect.bottom, pageRect.bottom);
        if (right < left || bottom <= top) continue;
        normalized.push({
          x: (left - pageRect.left) / pageRect.width,
          y: (top - pageRect.top) / pageRect.height,
          width: (right - left) / pageRect.width,
          height: (bottom - top) / pageRect.height,
        });
      }
      if (normalized.length) byPage.set(state.pageNumber, this.coalesceSelectionRects(normalized));
    }
    if (!byPage.size) return;
    const selectionBounds = range.getBoundingClientRect();
    const x = Number.isFinite(clientX) ? clientX! : selectionBounds.left + selectionBounds.width / 2;
    const y = Number.isFinite(clientY) ? clientY! : selectionBounds.bottom;
    this.selection = { quote, pages: byPage, x, y };
    if (this.extensionGroupId) this.showExtensionPalette();
    else this.showSelectionPalette();
  }

  /**
   * Boxes and text for the selected part of each PDF text-layer text node.
   * `range.getClientRects()` also returns the full border box of every element
   * the range wholly contains; a selection crossing a page boundary contains
   * page-sized layers (canvas, marks) between the two text layers, which
   * turned into marks covering both pages.
   */
  private selectedTextLayerRects(range: Range): { rects: DOMRect[]; quote: string } {
    const doc = range.startContainer.ownerDocument ?? document;
    const common = range.commonAncestorContainer;
    const root = common.nodeType === Node.TEXT_NODE ? common.parentNode : common;
    const rects: DOMRect[] = [];
    let quote = "";
    let previous: Node | null = null;
    if (!root) return { rects, quote };
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!range.intersectsNode(node) || !node.parentElement?.closest(".lumod-text-layer")) continue;
      const text = node.textContent ?? "";
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : text.length;
      if (end <= start) continue;
      const part = doc.createRange();
      part.setStart(node, start);
      part.setEnd(node, end);
      const partRects = Array.from(part.getClientRects());
      const piece = text.slice(start, end);
      // The text layer has one element per run of text, with no space at a
      // line's end, so joining runs would glue the last word of one line to
      // the first of the next ("andsophisticates"). Add a space at a line
      // break, unless the line ends in a hyphen or either side has a space.
      if (quote && startsNewLine(rects.at(-1), partRects[0], previous, node) && !/[\s\-\u00ad\u2010]$/.test(quote) && !/^\s/.test(piece)) quote += " ";
      rects.push(...partRects);
      quote += piece;
      previous = node;
    }
    return { rects, quote };
  }

  private selectionRangeBelongsToReader(range: Range): boolean {
    const start = range.startContainer.instanceOf(Element) ? range.startContainer : range.startContainer.parentElement;
    const end = range.endContainer.instanceOf(Element) ? range.endContainer : range.endContainer.parentElement;
    return Boolean(start && end
      && this.pagesEl.contains(start)
      && this.pagesEl.contains(end)
      && start.closest(".lumod-text-layer")
      && end.closest(".lumod-text-layer"));
  }

  private scheduleMobileSelectionCapture(clientX?: number, clientY?: number, delay = 170): void {
    if (!this.mobileRuntime || !this.rootEl?.isConnected) return;
    window.clearTimeout(this.selectionChangeTimer);
    this.selectionChangeTimer = window.setTimeout(() => {
      this.selectionChangeTimer = 0;
      if (this.suppressNextSelectionCapture) {
        this.suppressNextSelectionCapture = false;
        return;
      }
      const selection = this.containerEl.ownerDocument.defaultView?.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) {
        // Tapping a palette control can collapse the native text selection on
        // iOS. Keep the already captured geometry until the user applies a
        // style or taps outside the palette.
        if (!this.selectionPalette) this.selection = null;
        return;
      }
      const quote = selection.getRangeAt(0).toString().replace(/\s+/g, " ").trim();
      if (this.selectionPalette && quote && quote === this.selection?.quote) return;
      this.captureSelection(clientX, clientY);
    }, delay);
  }

  private coalesceSelectionRects(rects: NormalizedRect[]): NormalizedRect[] {
    const ordered = rects.slice().sort((left, right) => left.y - right.y || left.x - right.x);
    const merged: NormalizedRect[] = [];
    for (const rect of ordered) {
      let match = -1;
      for (let index = merged.length - 1; index >= 0; index--) {
        const candidate = merged[index];
        // Rects are y-sorted, so once the newest candidate is entirely above
        // this line no earlier entry can match. This keeps long selections
        // effectively linear instead of comparing every pair of fragments.
        if (candidate.y + candidate.height < rect.y) break;
        const overlap = Math.min(candidate.y + candidate.height, rect.y + rect.height) - Math.max(candidate.y, rect.y);
        const sharedHeight = overlap / Math.max(.000001, Math.min(candidate.height, rect.height));
        const horizontalDistance = Math.max(0,
          Math.max(rect.x - (candidate.x + candidate.width), candidate.x - (rect.x + rect.width)));
        const joinDistance = Math.max(.0015, Math.min(candidate.height, rect.height) * .45);
        if (sharedHeight >= .72 && horizontalDistance <= joinDistance) {
          match = index;
          break;
        }
      }
      if (match >= 0) {
        const previous = merged[match];
        const right = Math.max(previous.x + previous.width, rect.x + rect.width);
        const bottom = Math.max(previous.y + previous.height, rect.y + rect.height);
        previous.x = Math.min(previous.x, rect.x);
        previous.y = Math.min(previous.y, rect.y);
        previous.width = right - previous.x;
        previous.height = bottom - previous.y;
      } else {
        merged.push({ ...rect });
      }
    }
    return merged.filter(rect => rect.width > 0 && rect.height > 0);
  }

  private pageRangeForClientRects(rects: DOMRect[]): [number, number] {
    if (!this.pdfDocument) return [1, 0];
    const root = this.scrollEl.getBoundingClientRect();
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    for (const rect of rects) {
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    }
    const minY = this.scrollEl.scrollTop + top - root.top;
    const maxY = this.scrollEl.scrollTop + bottom - root.top;
    let low = 1;
    let high = this.pdfDocument.numPages;
    let first = high;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const shell = this.pages.get(middle)?.shell;
      if (!shell) break;
      if (shell.offsetTop + shell.offsetHeight >= minY) {
        first = middle;
        high = middle - 1;
      } else low = middle + 1;
    }
    low = first;
    high = this.pdfDocument.numPages;
    let last = first;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const shell = this.pages.get(middle)?.shell;
      if (!shell) break;
      if (shell.offsetTop <= maxY) {
        last = middle;
        low = middle + 1;
      } else high = middle - 1;
    }
    return [first, last];
  }

  private showSelectionPalette(): void {
    if (!this.selection) return;
    const pendingSelection = this.selection;
    this.selectionPalette?.remove();
    this.selectionPalette = null;
    const palette = this.detachedDocument().body.createDiv({ cls: "lumod-selection-palette lumod-text-palette" });
    this.prepareDetachedSurface(palette);
    if (this.mobileRuntime) {
      palette.setAttribute("role", "toolbar");
      palette.setAttribute("aria-label", "PDF annotation tools");
    }
    this.selectionPalette = palette;
    // The same toolbar as ePub Reader's: pick a style, tap a color to mark the
    // text in it; tag and note mark it in the last color used, then ask.
    const palette_ = this.paletteColors();
    const color = palette_.includes(lastSelectionColor) ? lastSelectionColor : palette_[0] ?? MARK_COLORS[0];
    const colors = palette.createDiv({ cls: "lumod-color-row" });
    for (const value of palette_) {
      const label = `Highlight in ${colorName(value, this.colorNames)}`;
      const chip = colors.createEl("button", { cls: "lumod-color-chip", attr: { "aria-label": label, title: label } });
      chip.dataset.color = value;
      chip.style.setProperty("--mark-color", value);
      chip.classList.toggle("is-active", value === color);
      chip.addEventListener("click", event => {
        event.stopPropagation();
        lastSelectionColor = value;
        this.commitSelection("highlight", value, false);
      });
    }
    const actions = palette.createDiv({ cls: "lumod-palette-actions" });
    // As in ePub Reader, highlights saved this way are also listed in the book note's Quotes property.
    actions.append(iconButton("tag", "Highlight and add tags", () => this.commitAndEdit("highlight", color, ".lumod-tags-input", { listedInQuotes: true })));
    actions.append(iconButton("notebook-pen", "Highlight and add note", () => this.commitAndEdit("highlight", color, ".lumod-note-input")));
    actions.append(iconButton("copy", "Copy selected text", () => {
      void this.writeClipboard(pendingSelection.quote);
      this.closeSelectionPalette();
    }));
    actions.append(iconButton("book-a", "Define", () => {
      void this.lookUpSelection(pendingSelection, color, "define");
    }));
    actions.append(iconButton("languages", "Translate", () => {
      void this.lookUpSelection(pendingSelection, color, "translate");
    }));
    // Close stands out (red, bold); on phones and tablets it sits to the right of both rows.
    const close = iconButton("x", "Close", () => this.closeSelectionPalette());
    close.addClass("lumod-palette-close");
    palette.append(close);
    if (this.mobileRuntime) return;
    const width = palette.offsetWidth || 390;
    palette.style.left = `${clamp(pendingSelection.x - width / 2, 12, window.innerWidth - width - 12)}px`;
    palette.style.top = `${clamp(pendingSelection.y + 12, 12, window.innerHeight - 96)}px`;
  }

  private showExtensionPalette(): void {
    if (!this.selection || !this.extensionGroupId) return;
    const pendingSelection = this.selection;
    this.selectionPalette?.remove();
    const palette = this.detachedDocument().body.createDiv({ cls: "lumod-selection-palette lumod-extension-palette" });
    this.prepareDetachedSurface(palette);
    if (this.mobileRuntime) {
      palette.setAttribute("role", "dialog");
      palette.setAttribute("aria-label", "Extend annotation");
    }
    this.selectionPalette = palette;
    const controls = palette.createDiv({ cls: "lumod-extension-controls" });
    controls.createSpan({ cls: "lumod-extension-label", text: "Extend annotation" });
    const actions = controls.createDiv({ cls: "lumod-palette-actions" });
    actions.append(iconButton("check", "Apply extension", () => this.commitExtension()));
    actions.append(iconButton("x", "Cancel extension", () => this.cancelExtension()));
    palette.createDiv({
      cls: "lumod-extension-preview",
      text: pendingSelection.quote,
      attr: { "aria-label": "Selected text preview", role: "status" },
    });
    if (this.mobileRuntime) return;
    const width = palette.offsetWidth || 320;
    const height = palette.offsetHeight || 88;
    const below = pendingSelection.y + 12;
    const top = below + height <= window.innerHeight - 12
      ? below
      : pendingSelection.y - height - 12;
    palette.style.left = `${clamp(pendingSelection.x - width / 2, 12, window.innerWidth - width - 12)}px`;
    palette.style.top = `${clamp(top, 12, window.innerHeight - height - 12)}px`;
  }

  private commitExtension(): void {
    if (!this.selection || !this.extensionGroupId || !this.bundle) return;
    const members = this.index.inGroup(this.extensionGroupId);
    if (!members.length) {
      this.cancelExtension();
      new Notice("The annotation to extend could not be found.");
      return;
    }
    const selection = this.selection;
    const groupId = this.extensionGroupId;
    const template = this.index.get(groupId) ?? members[0];
    const now = Date.now();
    const normalizedExtension = selection.quote.replace(/\s+/g, " ").trim();
    const originalQuote = template.quote.replace(/\s+/g, " ").trim();
    const mergedQuote = !normalizedExtension || originalQuote.includes(normalizedExtension)
      ? originalQuote
      : `${originalQuote} ${normalizedExtension}`.trim();
    const byPage = new Map<number, PdfAnnotation>();
    for (const member of members) if (!byPage.has(member.page)) byPage.set(member.page, member);
    const updated = new Map<string, PdfAnnotation>();
    for (const member of members) {
      updated.set(member.id, { ...member, groupId, quote: mergedQuote, updatedAt: now });
    }
    for (const [page, rects] of selection.pages) {
      const existing = byPage.get(page);
      if (existing) {
        updated.set(existing.id, {
          ...existing,
          groupId,
          quote: mergedQuote,
          rects: this.mergeAnnotationRects(existing.rects, rects),
          updatedAt: now,
        });
      } else {
        const continuation = newAnnotation(page, this.mergeAnnotationRects([], rects), mergedQuote, template.color, template.style);
        continuation.groupId = groupId;
        continuation.note = template.note;
        continuation.tags = template.tags.slice();
        updated.set(continuation.id, continuation);
      }
    }
    const pages = new Set<number>();
    for (const annotation of updated.values()) {
      this.index.put(annotation);
      this.bundle.repository.queue({ op: "put", annotation });
      pages.add(annotation.page);
    }
    this.closeSelectionPalette();
    this.finishExtension();
    for (const page of pages) this.renderMarks(page);
    this.refreshInspector();
    new Notice(`Annotation extended across ${pages.size} page${pages.size === 1 ? "" : "s"}.`);
  }

  private mergeAnnotationRects(existing: NormalizedRect[], added: NormalizedRect[]): NormalizedRect[] {
    const merged = existing.slice();
    for (const rect of added) {
      const duplicate = merged.some(item => Math.abs(item.x - rect.x) < .0005
        && Math.abs(item.y - rect.y) < .0005
        && Math.abs(item.width - rect.width) < .0005
        && Math.abs(item.height - rect.height) < .0005);
      if (!duplicate) merged.push(rect);
    }
    return merged;
  }

  private cancelExtension(): void {
    this.closeSelectionPalette();
    this.finishExtension();
  }

  private finishExtension(): void {
    this.extensionGroupId = null;
    this.rootEl?.classList.remove("is-extending-annotation");
  }

  /** Marks the selection, opens its editor and puts the cursor in the field `selector` names (tags or note). */
  private commitAndEdit(style: MarkStyle, color: string, selector: string, flags?: Pick<PdfAnnotation, "listedInQuotes">): void {
    if (!this.commitSelection(style, color, true, undefined, flags)) return;
    window.setTimeout(() => this.editor?.querySelector<HTMLElement>(selector)?.focus(), 0);
  }

  private commitSelection(style: MarkStyle, color: string, openEditor: boolean, extra?: Pick<PdfAnnotation, "note" | "tags">, flags?: Pick<PdfAnnotation, "listedInQuotes">): PdfAnnotation | null {
    if (!this.selection || !this.bundle) return null;
    let first: PdfAnnotation | null = null;
    // A selection across a page break is one logical annotation: the parts on
    // later pages join the first part's group, as extended annotations do.
    const pages = Array.from(this.selection.pages.entries()).sort((a, b) => a[0] - b[0]);
    for (const [page, rects] of pages) {
      const annotation = newAnnotation(page, rects, this.selection.quote, color, style);
      if (first) annotation.groupId = first.id;
      if (extra) Object.assign(annotation, { note: extra.note, tags: extra.tags.slice() });
      if (flags?.listedInQuotes) annotation.listedInQuotes = true;
      this.index.put(annotation);
      this.bundle.repository.queue({ op: "put", annotation });
      this.renderMarks(page);
      first ??= annotation;
    }
    if (this.mobileRuntime) this.containerEl.ownerDocument.defaultView?.getSelection()?.removeAllRanges();
    else window.getSelection()?.removeAllRanges();
    this.closeSelectionPalette();
    this.refreshInspector();
    if (openEditor && first) {
      const mark = this.pages.get(first.page)?.markHost?.querySelector<HTMLElement>(`[data-annotation-id="${first.id}"]`);
      if (mark) this.openEditor(first, mark);
    }
    return first;
  }

  /**
   * Defines the selected English word, or translates other languages, and
   * shows the result in place of the selection toolbar. The selection is kept
   * so the result can be saved as a highlight with the result as its note.
   */
  /** "define" looks the word up (other languages are translated into English); "translate" asks for a language. */
  private async lookUpSelection(pending: PendingSelection, color: string, mode: "define" | "translate" = "define"): Promise<void> {
    this.closeLookupPanel();
    this.closeSelectionPalette();
    if (!this.rootEl) return;
    // The panel shared with ePub Reader: top centre of the reader, never over the selection.
    const panel = new LookupPanel(this.rootEl, {
      text: pending.quote,
      onCopy: text => this.writeClipboard(text),
      onSave: async result => {
        this.selection = pending;
        // Words saved from Define are always blue, so they stand out from other highlights.
        const saveColor = mode === "define" ? DEFINITION_COLOR : color;
        if (!this.commitSelection("highlight", saveColor, false, { note: lookupSummary(result), tags: [lookupTag(result)] })) {
          throw new Error("Could not highlight the selection.");
        }
      },
      onClose: () => {
        if (this.lookupPanel === panel) this.lookupPanel = null;
      },
    });
    this.lookupPanel = panel;
    if (mode === "translate") {
      panel.translate(pending.quote);
      return;
    }
    try {
      const result = await lookUpSelection(pending.quote);
      if (panel.isOpen) panel.showResult(result);
    } catch (error) {
      console.error("Word lookup failed", error);
      if (panel.isOpen) panel.showError(error);
    }
  }

  private closeLookupPanel(): void {
    this.lookupPanel?.remove();
    this.lookupPanel = null;
  }

  /**
   * Before 1.0.19 a selection across a page break was saved as separate,
   * ungrouped annotations (one per page) with the same quote and creation time.
   * Join those into one logical annotation so they list and export once.
   */
  private groupSplitHighlights(): void {
    if (!this.bundle) return;
    const candidates = new Map<string, PdfAnnotation[]>();
    for (const item of this.index.all()) {
      if (item.groupId || item.kind !== "text" || !item.quote.trim()) continue;
      const key = `${item.createdAt}\u0000${item.quote}\u0000${item.color}\u0000${item.style}`;
      const list = candidates.get(key) ?? [];
      list.push(item);
      candidates.set(key, list);
    }
    for (const list of candidates.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.page - b.page);
      const consecutive = list.every((item, index) => index === 0 || item.page === list[index - 1].page + 1);
      if (!consecutive) continue;
      const anchor = list[0];
      const note = list.find(item => item.note.trim())?.note ?? "";
      const tags = list.find(item => item.tags.length)?.tags ?? [];
      for (const item of list) {
        const updated = { ...item, groupId: item === anchor ? undefined : anchor.id, note, tags: tags.slice() };
        if (item !== anchor || note !== item.note || tags.length !== item.tags.length) {
          this.index.put(updated);
          this.bundle.repository.queue({ op: "put", annotation: updated });
        }
      }
    }
  }

  private renderMarks(pageNumber: number): void {
    const state = this.pages.get(pageNumber);
    if (!state?.mounted || !state.markHost) return;
    const markHost = state.markHost;
    state.markGeneration++;
    if (state.markFrame) window.cancelAnimationFrame(state.markFrame);
    state.markFrame = undefined;
    state.markHitGrid = undefined;
    state.markWideHits = undefined;
    markHost.empty();
    const annotations = this.index.onPage(pageNumber);
    const rectCount = annotations.reduce((total, annotation) => total + annotation.rects.length, 0);
    const domMarkLimit = this.mobileRuntime ? MOBILE_MAX_DOM_MARK_RECTS : MAX_DOM_MARK_RECTS;
    if (rectCount > domMarkLimit) {
      this.renderDenseMarks(state, annotations, state.markGeneration);
      return;
    }
    for (const annotation of annotations) {
      for (let rectIndex = 0; rectIndex < annotation.rects.length; rectIndex++) {
        const rect = annotation.rects[rectIndex];
        const mark = markHost.createDiv({ cls: `lumod-mark style-${annotation.style}` });
        if (annotation.kind === "page-note") {
          mark.addClass("is-page-note");
          mark.setAttribute("aria-label", `Page ${annotation.page} note`);
          setIcon(mark, "sticky-note");
        } else if (annotation.kind === "area") {
          // Only the corner tab takes clicks, so text inside the box can still be selected.
          mark.addClass("is-area");
          const handle = mark.createDiv({ cls: "lumod-area-handle", attr: { "aria-label": `Area on page ${annotation.page}` } });
          setIcon(handle, "image");
        }
        mark.dataset.annotationId = annotation.id;
        if (this.mobileRuntime) {
          if (rectIndex === 0) {
            mark.tabIndex = 0;
            mark.setAttribute("role", "button");
            mark.setAttribute("aria-label", `${annotation.kind === "page-note" ? "Page note" : annotation.kind === "area" ? "Area" : markLabel(annotation.style)} on page ${annotation.page}`);
          } else mark.setAttribute("aria-hidden", "true");
        }
        mark.style.setProperty("--mark-color", annotation.color);
        mark.style.left = `${rect.x * 100}%`;
        mark.style.top = `${rect.y * 100}%`;
        mark.style.width = `${rect.width * 100}%`;
        mark.style.height = `${rect.height * 100}%`;
      }
    }
  }

  private renderDenseMarks(state: PageState, annotations: PdfAnnotation[], generation: number): void {
    if (!state.stage || !state.markHost) return;
    const width = Math.max(1, state.stage.clientWidth);
    const height = Math.max(1, state.stage.clientHeight);
    const canvas = state.markHost.createEl("canvas", { cls: "lumod-dense-mark-canvas" });
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const desiredPixels = width * height * dpr * dpr;
    const markCanvasPixelLimit = this.mobileRuntime ? MOBILE_MAX_MARK_CANVAS_PIXELS : MAX_MARK_CANVAS_PIXELS;
    const factor = desiredPixels > markCanvasPixelLimit ? Math.sqrt(markCanvasPixelLimit / desiredPixels) : 1;
    canvas.width = Math.max(1, Math.floor(width * dpr * factor));
    canvas.height = Math.max(1, Math.floor(height * dpr * factor));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(canvas.width / width, canvas.height / height);
    const hitGrid = new Map<number, PdfAnnotation[]>();
    const wideHits: PdfAnnotation[] = [];
    state.markHitGrid = hitGrid;
    state.markWideHits = wideHits;
    let annotationIndex = 0;
    let rectIndex = 0;

    const drawChunk = () => {
      if (!state.mounted || generation !== state.markGeneration) return;
      let drawn = 0;
      const frameBudget = this.mobileRuntime
        ? (this.isScrolling ? MOBILE_MARK_RECTS_PER_SCROLL_FRAME : MOBILE_MARK_RECTS_PER_FRAME)
        : (this.isScrolling ? MARK_RECTS_PER_SCROLL_FRAME : MARK_RECTS_PER_FRAME);
      while (annotationIndex < annotations.length && drawn < frameBudget) {
        const annotation = annotations[annotationIndex];
        while (rectIndex < annotation.rects.length && drawn < frameBudget) {
          const rect = annotation.rects[rectIndex++];
          this.drawDenseMark(context, annotation, rect, width, height);
          this.addDenseHit(hitGrid, wideHits, annotation, rect);
          drawn++;
        }
        if (rectIndex >= annotation.rects.length) {
          annotationIndex++;
          rectIndex = 0;
        }
      }
      if (annotationIndex < annotations.length) state.markFrame = window.requestAnimationFrame(drawChunk);
      else state.markFrame = undefined;
    };
    drawChunk();
  }

  private drawDenseMark(
    context: CanvasRenderingContext2D,
    annotation: PdfAnnotation,
    rect: NormalizedRect,
    pageWidth: number,
    pageHeight: number,
  ): void {
    const x = rect.x * pageWidth;
    const y = rect.y * pageHeight;
    const width = rect.width * pageWidth;
    const height = rect.height * pageHeight;
    context.save();
    context.fillStyle = annotation.color;
    context.strokeStyle = annotation.color;
    context.lineWidth = annotation.style === "underline" || annotation.style === "dashed" || annotation.style === "dotted" ? 3 : 2;
    if (annotation.kind === "page-note") {
      const size = 26;
      context.globalAlpha = 1;
      context.beginPath();
      context.roundRect(x, y, size, size, 7);
      context.fill();
      context.strokeStyle = "rgba(20,20,20,.62)";
      context.stroke();
      context.beginPath();
      context.moveTo(x + 7, y + 8);
      context.lineTo(x + 19, y + 8);
      context.moveTo(x + 7, y + 13);
      context.lineTo(x + 16, y + 13);
      context.stroke();
    } else if (annotation.style === "highlight") {
      context.globalAlpha = .30;
      context.fillRect(x, y, width, height);
    } else if (annotation.style === "box") {
      context.globalAlpha = .12;
      context.fillRect(x, y, width, height);
      context.globalAlpha = 1;
      context.strokeRect(x + 1, y + 1, Math.max(0, width - 2), Math.max(0, height - 2));
    } else if (annotation.style === "strike") {
      context.beginPath();
      context.moveTo(x, y + height / 2);
      context.lineTo(x + width, y + height / 2);
      context.stroke();
    } else {
      if (annotation.style === "comment") {
        context.globalAlpha = .15;
        context.fillRect(x, y, width, height);
        context.globalAlpha = 1;
      }
      if (annotation.style === "dashed") context.setLineDash([6, 4]);
      if (annotation.style === "dotted" || annotation.style === "comment") {
        context.setLineDash([1, 4]);
        context.lineCap = "round";
      }
      context.beginPath();
      context.moveTo(x, y + height - 1.5);
      context.lineTo(x + width, y + height - 1.5);
      context.stroke();
    }
    context.restore();
  }

  private addDenseHit(
    grid: Map<number, PdfAnnotation[]>,
    wideHits: PdfAnnotation[],
    annotation: PdfAnnotation,
    rect: NormalizedRect,
  ): void {
    const padding = annotation.kind === "page-note" ? 1 : 0;
    const left = clamp(Math.floor(rect.x * MARK_HIT_GRID_SIZE) - padding, 0, MARK_HIT_GRID_SIZE - 1);
    const right = clamp(Math.floor((rect.x + rect.width) * MARK_HIT_GRID_SIZE) + padding, 0, MARK_HIT_GRID_SIZE - 1);
    const top = clamp(Math.floor(rect.y * MARK_HIT_GRID_SIZE) - padding, 0, MARK_HIT_GRID_SIZE - 1);
    const bottom = clamp(Math.floor((rect.y + rect.height) * MARK_HIT_GRID_SIZE) + padding, 0, MARK_HIT_GRID_SIZE - 1);
    if ((right - left + 1) * (bottom - top + 1) > 64) {
      if (wideHits.at(-1)?.id !== annotation.id) wideHits.push(annotation);
      return;
    }
    for (let row = top; row <= bottom; row++) {
      for (let column = left; column <= right; column++) {
        const key = row * MARK_HIT_GRID_SIZE + column;
        let values = grid.get(key);
        if (!values) grid.set(key, values = []);
        if (values.at(-1)?.id !== annotation.id) values.push(annotation);
      }
    }
  }

  private openDenseAnnotationAtPoint(event: MouseEvent, state: PageState): void {
    const annotation = this.denseAnnotationAtPoint(event, state);
    if (!annotation) return;
    event.preventDefault();
    event.stopPropagation();
    this.openEditorAtRect(annotation, new DOMRect(event.clientX, event.clientY, 1, 1));
  }

  private openDenseAnnotationMenuAtPoint(event: MouseEvent, state: PageState): void {
    const annotation = this.denseAnnotationAtPoint(event, state);
    if (!annotation) return;
    event.preventDefault();
    event.stopPropagation();
    this.showAnnotationMenu(event, annotation);
  }

  private denseAnnotationAtPoint(event: MouseEvent, state: PageState): PdfAnnotation | null {
    const grid = state.markHitGrid;
    if (!grid || !state.mounted || !state.stage) return null;
    const selection = this.mobileRuntime
      ? this.containerEl.ownerDocument.defaultView?.getSelection()
      : window.getSelection();
    if (selection && !selection.isCollapsed) return null;
    const bounds = state.stage.getBoundingClientRect();
    const x = clamp((event.clientX - bounds.left) / Math.max(1, bounds.width), 0, 1);
    const y = clamp((event.clientY - bounds.top) / Math.max(1, bounds.height), 0, 1);
    const column = clamp(Math.floor(x * MARK_HIT_GRID_SIZE), 0, MARK_HIT_GRID_SIZE - 1);
    const row = clamp(Math.floor(y * MARK_HIT_GRID_SIZE), 0, MARK_HIT_GRID_SIZE - 1);
    const candidates = [state.markWideHits ?? [], grid.get(row * MARK_HIT_GRID_SIZE + column) ?? []];
    const seen = new Set<string>();
    for (const group of candidates) {
      for (let index = group.length - 1; index >= 0; index--) {
        const annotation = group[index];
        if (seen.has(annotation.id)) continue;
        seen.add(annotation.id);
        const hit = annotation.rects.some(rect => {
          const extraX = annotation.kind === "page-note" ? 13 / Math.max(1, bounds.width) : 0;
          const extraY = annotation.kind === "page-note" ? 13 / Math.max(1, bounds.height) : 0;
          return x >= rect.x - extraX && x <= rect.x + rect.width + extraX
            && y >= rect.y - extraY && y <= rect.y + rect.height + extraY;
        });
        if (hit) return annotation;
      }
    }
    return null;
  }

  private showAnnotationMenu(event: MouseEvent, annotation: PdfAnnotation): void {
    this.annotationMenu(annotation).showAtMouseEvent(event);
  }

  private annotationMenu(annotation: PdfAnnotation): Menu {
    const menu = new Menu();
    menu.addItem(item => item
      .setTitle(annotation.kind === "page-note" ? "Copy link to annotation" : "Copy link to highlight")
      .setIcon("link")
      .onClick(() => void this.copyAnnotationLink(annotation)));
    if (this.mobileRuntime) {
      menu.addItem(item => item
        .setTitle("Edit annotation")
        .setIcon("pencil")
        .onClick(() => {
          const state = this.pages.get(annotation.page);
          if (state) this.openEditorAtRect(annotation, this.annotationClientRect(annotation, state));
        }));
    }
    return menu;
  }

  private beginMobileLongPress(event: PointerEvent): void {
    this.cancelMobileLongPress();
    if (!event.isPrimary || event.pointerType === "mouse" || event.button !== 0) return;
    const state = this.pageStateFromEvent(event);
    if (!state) return;
    const mark = event.target instanceof Element ? event.target.closest<HTMLElement>(".lumod-mark") : null;
    const annotation = mark?.dataset.annotationId
      ? this.index.get(mark.dataset.annotationId)
      : this.denseAnnotationAtPoint(event, state);
    if (!annotation) return;
    this.longPressPointerId = event.pointerId;
    this.longPressX = event.clientX;
    this.longPressY = event.clientY;
    this.longPressTimer = window.setTimeout(() => {
      this.longPressTimer = 0;
      this.longPressPointerId = null;
      this.suppressNextAnnotationClick = true;
      this.ignoreContextMenuUntil = Date.now() + 900;
      this.annotationMenu(annotation).showAtPosition({ x: this.longPressX, y: this.longPressY }, this.containerEl.ownerDocument);
      window.setTimeout(() => { this.suppressNextAnnotationClick = false; }, 900);
    }, MOBILE_LONG_PRESS_MS);
  }

  private moveMobileLongPress(event: PointerEvent): void {
    if (event.pointerId !== this.longPressPointerId) return;
    if (Math.hypot(event.clientX - this.longPressX, event.clientY - this.longPressY) > 10) this.cancelMobileLongPress();
  }

  private endMobileLongPress(pointerId: number): void {
    if (pointerId === this.longPressPointerId) this.cancelMobileLongPress();
  }

  private cancelMobileLongPress(): void {
    if (this.longPressTimer) window.clearTimeout(this.longPressTimer);
    this.longPressTimer = 0;
    this.longPressPointerId = null;
  }

  private async copyAnnotationLink(annotation: PdfAnnotation): Promise<void> {
    if (!this.file) return;
    const link = annotationMarkdownLink(this.app.vault.getName(), this.file.path, annotation);
    try {
      await this.writeClipboard(link);
      new Notice(annotation.kind === "page-note" ? "Annotation link copied." : "Highlight link copied.");
    } catch (error) {
      console.error("Lumen could not copy an annotation link", error);
      new Notice("Could not copy the annotation link.");
    }
  }

  private annotationClientRect(annotation: PdfAnnotation, state: PageState): DOMRect {
    const stage = (state.stage ?? state.shell).getBoundingClientRect();
    const rect = annotation.rects[0] ?? { x: 0, y: 0, width: 0, height: 0 };
    return new DOMRect(
      stage.left + rect.x * stage.width,
      stage.top + rect.y * stage.height,
      Math.max(1, rect.width * stage.width),
      Math.max(1, rect.height * stage.height),
    );
  }

  private openEditor(annotation: PdfAnnotation, anchor: HTMLElement): void {
    this.openEditorAtRect(annotation, anchor.getBoundingClientRect());
  }

  private openEditorAtRect(annotation: PdfAnnotation, rect: DOMRect): void {
    if (this.extensionGroupId) this.finishExtension();
    this.closeSelectionPalette();
    this.closeEditor();
    const editor = this.detachedDocument().body.createDiv({ cls: "lumod-mark-editor" });
    this.applyThemeClasses(editor);
    this.prepareDetachedSurface(editor);
    if (this.mobileRuntime) {
      editor.setAttribute("role", "dialog");
      editor.setAttribute("aria-label", `Edit annotation on page ${annotation.page}`);
      editor.tabIndex = -1;
    }
    this.editor = editor;
    const heading = editor.createDiv({ cls: "lumod-editor-heading" });
    heading.createSpan({ text: this.annotationPageLabel(annotation, "Page ") });
    heading.append(iconButton("x", "Close editor", () => this.closeEditor()));
    this.populateEditor(editor, annotation, true);
    if (this.mobileRuntime) {
      window.setTimeout(() => editor.focus({ preventScroll: true }), 0);
      return;
    }
    const width = 330;
    editor.style.left = `${clamp(rect.left, 12, window.innerWidth - width - 12)}px`;
    editor.style.top = `${clamp(rect.bottom + 10, 12, window.innerHeight - 410)}px`;
  }

  private populateEditor(container: HTMLElement, annotation: PdfAnnotation, compact: boolean): void {
    const colors = container.createDiv({ cls: "lumod-color-row" });
    for (const color of this.paletteColors()) {
      const chip = colors.createEl("button", { cls: "lumod-color-chip", attr: { "aria-label": `Use ${colorName(color, this.colorNames)}` } });
      chip.style.setProperty("--mark-color", color);
      chip.classList.toggle("is-active", annotation.color === color);
      chip.addEventListener("click", () => {
        this.mutateAnnotation(annotation.id, { color });
        colors.querySelectorAll(".lumod-color-chip").forEach(item => item.classList.toggle("is-active", item === chip));
      });
    }
    // New marks are always highlights; older underlines, boxes and so on can be turned into one.
    if (annotation.kind === "text" && annotation.style !== "highlight") {
      const change = container.createEl("button", { cls: "lumod-make-highlight", text: `Change this ${markLabel(annotation.style).toLowerCase()} to a highlight` });
      change.addEventListener("click", () => {
        this.mutateAnnotation(annotation.id, { style: "highlight" });
        change.remove();
      });
    }
    if (annotation.kind === "area") {
      const preview = container.createDiv({ cls: "lumod-editor-area" });
      preview.createEl("img", { attr: { src: this.areaImageSrc(annotation), alt: `Area on page ${annotation.page}` } });
      if (compact) preview.classList.add("is-compact");
    } else if (annotation.kind !== "page-note") {
      const quote = container.createDiv({ cls: "lumod-editor-quote", text: annotation.quote });
      if (compact) quote.classList.add("is-compact");
    }
    const note = container.createEl("textarea", { cls: "lumod-note-input", attr: { placeholder: annotation.kind === "page-note" ? "Page note…" : "Add a note…", "aria-label": annotation.kind === "page-note" ? "Page note" : "Annotation note" } });
    note.value = annotation.note;
    const tags = container.createEl("input", { cls: "lumod-tags-input", attr: { placeholder: "Tags, separated by commas", "aria-label": "Annotation tags" } });
    tags.value = annotation.tags.join(", ");
    new TagSuggest(this.app, tags, () => this.index.all().flatMap(item => item.tags));
    // Save only the field being edited. The inspector and the floating editor
    // can both be open on one annotation; saving both fields from either would
    // overwrite the other editor's changes with stale values.
    const saveNote = () => this.mutateAnnotation(annotation.id, { note: note.value }, false, false);
    const saveTags = () => this.mutateAnnotation(annotation.id, { tags: parseTags(tags.value) }, false, false);
    note.addEventListener("input", saveNote);
    tags.addEventListener("input", saveTags);
    tags.addEventListener("change", saveTags);
    const actions = container.createDiv({ cls: "lumod-editor-actions" });
    if (annotation.kind === "area") {
      actions.append(iconButton("copy", "Copy image embed", () => void this.writeClipboard(`![[${areaImageName(annotation.groupId || annotation.id)}]]`)));
    } else actions.append(iconButton("copy", "Copy quoted text", () => void this.writeClipboard(annotation.quote)));
    if (annotation.kind === "text") {
      actions.append(iconButton("scan-text", "Extend annotation", () => this.beginExtension(annotation)));
    }
    if (compact) actions.append(iconButton("panel-right-open", "Open in inspector", () => {
      if (!this.inspector.classList.contains("is-open")) this.toggleInspector();
      this.openInspectorDetail(annotation.id);
      this.closeEditor();
    }));
    const remove = iconButton("trash-2", "Delete annotation", () => this.deleteAnnotation(annotation.id));
    remove.addClass("is-danger");
    actions.append(remove);
  }

  private beginExtension(annotation: PdfAnnotation): void {
    if (annotation.kind !== "text") return;
    this.extensionGroupId = this.index.groupId(annotation);
    this.rootEl.addClass("is-extending-annotation");
    this.closeEditor();
    new Notice("Select more PDF text, on this page or another page, then confirm the extension.");
  }

  private mutateAnnotation(id: string, patch: Partial<PdfAnnotation>, rerenderInspector = true, rerenderMarks = true): void {
    const members = this.index.inGroup(id);
    if (!members.length || !this.bundle) return;
    const now = Date.now();
    const pages = new Set<number>();
    for (const current of members) {
      const updated = { ...current, ...patch, updatedAt: now };
      this.index.put(updated);
      this.bundle.repository.queue({ op: "put", annotation: updated });
      pages.add(updated.page);
    }
    if (rerenderMarks) for (const page of pages) this.renderMarks(page);
    if (rerenderInspector) this.refreshInspector();
  }

  private deleteAnnotation(id: string): void {
    const members = this.index.inGroup(id);
    if (!members.length || !this.bundle) return;
    const now = Date.now();
    const pages = new Set<number>();
    for (const current of members) {
      this.index.remove(current.id);
      this.bundle.repository.queue({ op: "remove", id: current.id, at: now });
      pages.add(current.page);
      if (current.kind === "area" && !current.groupId) {
        const image = this.areaImageFile(current.id);
        if (image) void this.app.fileManager.trashFile(image);
      }
    }
    for (const page of pages) this.renderMarks(page);
    this.closeEditor();
    this.inspector.querySelector(".lumod-inspector-detail")?.remove();
    this.refreshInspector();
  }

  private filteredAnnotations(): PdfAnnotation[] {
    const filters = this.filters;
    const query = filters.query.trim().toLowerCase();
    const key = `${JSON.stringify(filters)}\u0000${this.colorNamesVersion}\u0000${this.outlineSections.length}`;
    if (this.inspectorCacheRevision === this.index.version && this.inspectorCacheKey === key) return this.inspectorCache;
    const all = this.index.logicalAll();
    this.inspectorCache = isUnfiltered(filters)
      ? all.slice()
      : all.filter(item => {
        if (filters.color && item.color !== filters.color) return false;
        if (filters.tag && !item.tags.includes(filters.tag)) return false;
        if (filters.section && this.sectionForPage(item.page) !== filters.section) return false;
        if (filters.note === "with-note" && !item.note.trim()) return false;
        if (filters.note === "without-note" && item.note.trim()) return false;
        if (filters.note === "page-notes" && item.kind !== "page-note") return false;
        if (!matchesDate(item.createdAt, filters.date)) return false;
        return !query || this.index.matches(item, query);
      });
    const byPosition = (a: PdfAnnotation, b: PdfAnnotation) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0) || a.createdAt - b.createdAt;
    if (filters.sort === "newest") this.inspectorCache.reverse();
    else if (filters.sort === "reading") this.inspectorCache.sort(byPosition);
    else if (filters.sort === "color") this.inspectorCache.sort((a, b) => compareColors(a.color, b.color, this.colorNames) || byPosition(a, b));
    this.inspectorCacheRevision = this.index.version;
    this.inspectorCacheKey = key;
    return this.inspectorCache;
  }

  private usesDirectInspectorWindow(): boolean {
    return isUnfiltered(this.filters) && (this.filters.sort === "newest" || this.filters.sort === "oldest");
  }

  private inspectorItemCount(): number {
    return this.usesDirectInspectorWindow() ? this.index.logicalSize : this.filteredAnnotations().length;
  }

  private refreshInspector(skipLayoutRead = false): void {
    if (!this.inspectorList) return;
    this.annotationCount.textContent = String(this.index.logicalSize);
    if (!this.inspector.classList.contains("is-open")) {
      this.filterBarKey = "";
      this.inspectorList.empty();
      this.inspector.querySelector(".lumod-inspector-detail")?.remove();
      return;
    }
    this.updateFilterBar();
    if (!skipLayoutRead) {
      const virtualHeight = this.inspectorVirtualHeight(this.inspectorItemCount());
      this.inspectorList.scrollTop = Math.min(this.inspectorList.scrollTop, Math.max(0, virtualHeight - this.inspectorList.clientHeight));
    }
    this.renderInspectorWindow(skipLayoutRead ? 500 : undefined, skipLayoutRead ? 0 : undefined);
  }

  private inspectorVirtualHeight(itemCount: number): number {
    return Math.min(itemCount * CARD_HEIGHT, MAX_INSPECTOR_SCROLL_HEIGHT);
  }

  private renderInspectorWindow(viewportOverride?: number, scrollTopOverride?: number): void {
    const directWindow = this.usesDirectInspectorWindow();
    const filteredItems = directWindow ? null : this.filteredAnnotations();
    const itemCount = directWindow ? this.index.logicalSize : filteredItems?.length ?? 0;
    // Read current layout before replacing the window. Initial opening passes
    // explicit values, so it performs no synchronous layout reads at all.
    // Reading clientHeight after empty() forces a layout of the empty list,
    // which clamps scrollTop to 0 and snaps the scrollbar back to the top.
    const scrollTop = scrollTopOverride ?? this.inspectorList.scrollTop;
    const viewport = (viewportOverride ?? this.inspectorList.clientHeight) || 500;
    this.inspectorList.empty();
    if (!itemCount) {
      this.inspectorList.createDiv({ cls: "lumod-empty", text: "No matching annotations" });
      return;
    }
    const logicalHeight = itemCount * CARD_HEIGHT;
    const virtualHeight = this.inspectorVirtualHeight(itemCount);
    const visibleCount = Math.max(1, Math.ceil(viewport / CARD_HEIGHT));
    const maxAnchor = Math.max(0, itemCount - visibleCount);
    const scrollRange = Math.max(1, virtualHeight - viewport);
    const anchor = logicalHeight <= virtualHeight
      ? Math.floor(scrollTop / CARD_HEIGHT)
      : Math.round((scrollTop / scrollRange) * maxAnchor);
    const cardOverscan = this.mobileRuntime ? MOBILE_CARD_OVERSCAN : CARD_OVERSCAN;
    const start = Math.max(0, anchor - cardOverscan);
    const end = Math.min(itemCount, anchor + visibleCount + cardOverscan);
    const windowItems = directWindow
      ? this.index.logicalSlice(start, end, this.filters.sort === "newest")
      : filteredItems?.slice(start, end) ?? [];
    const spacer = this.inspectorList.createDiv({ cls: "lumod-virtual-spacer" });
    spacer.style.height = `${virtualHeight}px`;
    const window = spacer.createDiv({ cls: "lumod-virtual-window" });
    const windowHeight = (end - start) * CARD_HEIGHT;
    const windowTop = logicalHeight <= virtualHeight
      ? start * CARD_HEIGHT
      : clamp(scrollTop - cardOverscan * CARD_HEIGHT, 0, Math.max(0, virtualHeight - windowHeight));
    window.style.transform = `translateY(${windowTop}px)`;
    for (let offset = 0; offset < windowItems.length; offset++) {
      const item = windowItems[offset];
      const card = window.createDiv({ cls: "lumod-annotation-card" });
      if (this.mobileRuntime) {
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute("aria-label", `Open annotation on page ${item.page}`);
      }
      card.style.top = `${offset * CARD_HEIGHT + 4}px`;
      card.style.setProperty("--mark-color", item.color);
      const meta = card.createDiv({ cls: "lumod-card-meta" });
      meta.createEl("strong", { text: this.annotationPageLabel(item, "p.") });
      meta.createSpan({ text: item.kind === "page-note" ? "page note" : item.kind === "area" ? "area" : item.note ? "note" : markLabel(item.style) });
      if (item.tags.length) meta.createSpan({ cls: "lumod-card-tags", text: item.tags.map(tag => `#${tag}`).join(" ") });
      meta.createSpan({ cls: "lumod-card-color", text: colorName(item.color, this.colorNames) });
      if (this.mobileRuntime) {
        const edit = iconButton("pencil", "Edit annotation", () => this.openInspectorDetail(item.id));
        edit.addClass("lumod-card-edit");
        edit.addEventListener("keydown", event => event.stopPropagation());
        meta.append(edit);
      }
      // Highlighted text first, styled the same with or without a note; the
      // note follows in regular weight. Page notes have no text of their own.
      if (item.kind === "page-note") {
        card.createDiv({ cls: "lumod-card-note", text: item.note || item.quote });
      } else if (item.kind === "area") {
        const image = card.createDiv({ cls: "lumod-card-area" });
        image.createEl("img", { attr: { src: this.areaImageSrc(item), alt: `Area on page ${item.page}`, loading: "lazy" } });
        if (item.note) {
          image.addClass("has-annotation");
          card.createDiv({ cls: "lumod-card-annotation", text: item.note });
        }
      } else {
        const main = card.createDiv({ cls: "lumod-card-note", text: item.quote });
        if (item.note) {
          main.addClass("has-annotation");
          card.createDiv({ cls: "lumod-card-annotation", text: item.note });
        }
      }
      const activate = () => {
        this.goToPage(item.page, "smooth", this.mobileRuntime ? item.rects[0]?.y : undefined);
        this.flashAnnotation(item.id);
        if (this.mobileRuntime) {
          if (this.inspector.classList.contains("is-open")) this.toggleInspector();
        } else this.openInspectorDetail(item.id);
      };
      card.addEventListener("click", activate);
      if (this.mobileRuntime) card.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        activate();
      });
    }
  }

  private openInspectorDetail(id: string): void {
    const annotation = this.index.get(id) ?? this.index.inGroup(id)[0];
    if (!annotation) return;
    this.inspector.querySelector(".lumod-inspector-detail")?.remove();
    const detail = this.inspector.createDiv({ cls: "lumod-inspector-detail" });
    const header = detail.createDiv({ cls: "lumod-panel-header" });
    header.append(iconButton("arrow-left", "Back to annotations", () => {
      detail.remove();
      this.refreshInspector();
    }));
    header.createSpan({ text: this.annotationPageLabel(annotation, "Page ") });
    this.populateEditor(detail, annotation, false);
  }

  private flashAnnotation(id: string): void {
    window.setTimeout(() => {
      const members = this.index.inGroup(id);
      for (const annotation of members) {
        const marks = this.rootEl.querySelectorAll<HTMLElement>(`[data-annotation-id="${annotation.id}"]`);
        marks.forEach(mark => mark.classList.add("is-flashing"));
        window.setTimeout(() => marks.forEach(mark => mark.classList.remove("is-flashing")), 900);
      }
    }, 420);
  }

  private annotationPageLabel(annotation: PdfAnnotation, prefix: string): string {
    const pages = Array.from(new Set(this.index.inGroup(annotation.id).map(item => item.page))).sort((a, b) => a - b);
    if (!pages.length) return `${prefix}${annotation.page}`;
    if (pages.length === 1) return `${prefix}${pages[0]}`;
    const consecutive = pages.every((page, index) => index === 0 || page === pages[index - 1] + 1);
    return consecutive ? `${prefix}${pages[0]}–${pages.at(-1)}` : `${prefix}${pages.join(", ")}`;
  }

  private async runSearch(rawQuery: string): Promise<void> {
    const query = rawQuery.trim();
    const generation = ++this.searchGeneration;
    this.searchResults.empty();
    this.clearSearchFlashes();
    if (query.length < 2 || !this.pdfDocument) return;
    this.searchResults.createDiv({ cls: "lumod-search-status", text: "Searching…" });
    const lower = query.toLocaleLowerCase();
    const hits: SearchHit[] = [];
    for (let pageNumber = 1; pageNumber <= this.pdfDocument.numPages; pageNumber++) {
      if (generation !== this.searchGeneration) return;
      if (hits.length >= 2000) break;
      try {
        const pageData = await this.getSearchablePageText(pageNumber);
        const haystack = pageData.text.toLocaleLowerCase();
        let from = 0;
        while (hits.length < 2000) {
          const index = haystack.indexOf(lower, from);
          if (index < 0) break;
          const end = index + query.length;
          hits.push({
            page: pageNumber,
            start: index,
            end,
            before: pageData.text.slice(Math.max(0, index - 110), index),
            match: pageData.text.slice(index, end),
            after: pageData.text.slice(end, end + 150),
            rects: this.searchRectsForRange(pageData.spans, index, end),
          });
          from = index + Math.max(1, query.length);
        }
      } catch { /* continue past malformed page text */ }
      const yieldInterval = this.mobileRuntime ? 3 : 6;
      if (pageNumber % yieldInterval === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    }
    if (generation !== this.searchGeneration) return;
    this.renderSearchHits(hits);
  }

  private async getSearchablePageText(pageNumber: number): Promise<SearchPageData> {
    const cached = this.pageTextCache.get(pageNumber);
    if (cached !== undefined) {
      // Refresh insertion order so repeated searches retain recently used
      // pages rather than the first pages encountered in the document.
      this.pageTextCache.delete(pageNumber);
      this.pageTextCache.set(pageNumber, cached);
      return cached;
    }
    const pdfDocument = this.pdfDocument;
    if (!pdfDocument) return { text: "", spans: [] };
    const page = await pdfDocument.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    let text = "";
    const spans: QuoteTextSpan[] = [];
    for (const raw of content.items) {
      if (!isPdfTextItem(raw)) continue;
      const item = raw;
      const value = normalizeSearchText(item.str ?? "").text;
      if (!value) continue;
      if (text) text += " ";
      const start = text.length;
      text += value;
      const transform: unknown[] = item.transform;
      const x = finiteNumber(transform[4]);
      const y = finiteNumber(transform[5]);
      const width = Math.max(finiteNumber(item.width), 1);
      const height = Math.max(finiteNumber(item.height, Math.hypot(finiteNumber(transform[2]), finiteNumber(transform[3]))), 1);
      const converted = rectangleValues(viewport.convertToViewportRectangle([x, y, x + width, y + height]));
      if (!converted) continue;
      const left = Math.min(converted[0], converted[2]);
      const right = Math.max(converted[0], converted[2]);
      const top = Math.min(converted[1], converted[3]);
      const bottom = Math.max(converted[1], converted[3]);
      spans.push({
        start,
        end: text.length,
        rect: {
          x: clamp(left / viewport.width, 0, 1),
          y: clamp(top / viewport.height, 0, 1),
          width: clamp((right - left) / viewport.width, 0, 1),
          height: clamp((bottom - top) / viewport.height, 0, 1),
        },
      });
    }
    const data = { text, spans };
    this.cacheSearchPage(pageNumber, data);
    if (!this.pages.get(pageNumber)?.mounted) page.cleanup?.();
    return data;
  }

  private cacheSearchPage(pageNumber: number, data: SearchPageData): void {
    const maxChars = this.mobileRuntime ? MOBILE_MAX_SEARCH_CACHE_CHARS : MAX_SEARCH_CACHE_CHARS;
    const maxSpans = this.mobileRuntime ? MOBILE_MAX_SEARCH_CACHE_SPANS : MAX_SEARCH_CACHE_SPANS;
    if (data.text.length > maxChars || data.spans.length > maxSpans) return;
    while (this.pageTextCache.size
      && (this.pageTextCacheChars + data.text.length > maxChars
        || this.pageTextCacheSpans + data.spans.length > maxSpans)) {
      let oldestPage: number | undefined;
      for (const pageNumber of this.pageTextCache.keys()) {
        oldestPage = pageNumber;
        break;
      }
      if (oldestPage === undefined) break;
      const oldest = this.pageTextCache.get(oldestPage);
      this.pageTextCache.delete(oldestPage);
      if (oldest) {
        this.pageTextCacheChars -= oldest.text.length;
        this.pageTextCacheSpans -= oldest.spans.length;
      }
    }
    this.pageTextCache.set(pageNumber, data);
    this.pageTextCacheChars += data.text.length;
    this.pageTextCacheSpans += data.spans.length;
  }

  private searchRectsForRange(spans: QuoteTextSpan[], start: number, end: number): NormalizedRect[] {
    return spans.filter(span => span.end > start && span.start < end).map(span => {
      const overlapStart = Math.max(span.start, start);
      const overlapEnd = Math.min(span.end, end);
      const length = Math.max(1, span.end - span.start);
      const startRatio = (overlapStart - span.start) / length;
      return {
        ...span.rect,
        x: span.rect.x + span.rect.width * startRatio,
        width: span.rect.width * ((overlapEnd - overlapStart) / length),
      };
    }).filter(rect => rect.width > 0 && rect.height > 0);
  }

  private renderSearchHits(hits: SearchHit[]): void {
    this.searchResults.empty();
    this.searchHitsByPage.clear();
    this.activeSearchHit = null;
    if (!hits.length) {
      this.searchResults.createDiv({ cls: "lumod-empty", text: "No matches" });
      return;
    }
    for (const hit of hits) {
      let pageHits = this.searchHitsByPage.get(hit.page);
      if (!pageHits) this.searchHitsByPage.set(hit.page, pageHits = []);
      pageHits.push(hit);
    }
    for (const state of this.mountedPages) this.renderSearchMarks(state.pageNumber);
    const cardLimit = this.mobileRuntime ? MOBILE_MAX_SEARCH_RESULT_CARDS : 160;
    const resultStatus = `${hits.length} match${hits.length === 1 ? "" : "es"}`
      + (this.mobileRuntime && hits.length > cardLimit ? ` · first ${cardLimit} shown` : "");
    this.searchResults.createDiv({ cls: "lumod-search-status", text: resultStatus });
    const doc = this.mobileRuntime ? this.containerEl.ownerDocument : document;
    for (const hit of hits.slice(0, cardLimit)) {
      const card = this.searchResults.createDiv({ cls: "lumod-search-card" });
      if (this.mobileRuntime) {
        card.tabIndex = 0;
        card.setAttribute("role", "button");
        card.setAttribute("aria-label", `Open search result on page ${hit.page}`);
      }
      card.createDiv({ cls: "lumod-card-meta", text: `p.${hit.page}` });
      const excerpt = card.createDiv({ cls: "lumod-search-excerpt" });
      excerpt.append(doc.createTextNode(hit.before));
      excerpt.createEl("mark", { text: hit.match });
      excerpt.append(doc.createTextNode(hit.after));
      const activate = () => {
        this.activeSearchHit = hit;
        this.goToPage(hit.page, "smooth", hit.rects[0]?.y);
        const state = this.pages.get(hit.page);
        if (state) {
          if (state.canvasReady) this.renderSearchMarks(hit.page);
          else void this.mountPage(state, true).then(() => this.renderSearchMarks(hit.page));
        }
        state?.shell.classList.add("is-search-flash");
        window.setTimeout(() => state?.shell.classList.remove("is-search-flash"), 850);
        if (this.mobileRuntime) this.closeSearchPanel(true);
      };
      card.addEventListener("click", activate);
      if (this.mobileRuntime) card.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        activate();
      });
    }
  }

  private renderSearchMarks(pageNumber: number): void {
    const state = this.pages.get(pageNumber);
    if (!state?.mounted || !state.searchHost) return;
    const searchHost = state.searchHost;
    searchHost.empty();
    const pageHits = this.searchHitsByPage.get(pageNumber) ?? [];
    const ordered = this.activeSearchHit?.page === pageNumber
      ? [this.activeSearchHit, ...pageHits.filter(hit => hit !== this.activeSearchHit)]
      : pageHits;
    let rendered = 0;
    const rectLimit = this.mobileRuntime ? MOBILE_MAX_SEARCH_RECTS_PER_PAGE : MAX_SEARCH_RECTS_PER_PAGE;
    for (const hit of ordered) {
      const exactRects = state.textReady ? this.searchRectsForRenderedRange(state, hit.start, hit.end) : null;
      for (const rect of exactRects ?? hit.rects) {
        if (rendered >= rectLimit) return;
        const mark = searchHost.createDiv({ cls: "lumod-search-match" });
        mark.classList.toggle("is-current", hit === this.activeSearchHit);
        mark.style.left = `${rect.x * 100}%`;
        mark.style.top = `${rect.y * 100}%`;
        mark.style.width = `${rect.width * 100}%`;
        mark.style.height = `${rect.height * 100}%`;
        rendered++;
      }
    }
  }

  private searchRectsForRenderedRange(state: PageState, start: number, end: number): NormalizedRect[] | null {
    if (!state.stage || !state.searchTextRuns?.length || end <= start) return null;
    const stageRect = state.stage.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return null;
    const rects: NormalizedRect[] = [];
    let coveredUntil = start;
    let low = 0;
    let high = state.searchTextRuns.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (state.searchTextRuns[middle].end <= start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < state.searchTextRuns.length; index++) {
      const run = state.searchTextRuns[index];
      if (run.start >= end) break;
      const overlapStart = Math.max(start, run.start);
      const overlapEnd = Math.min(end, run.end);
      // A one-character gap is the synthetic space inserted between PDF text
      // items. A larger gap means a rendered run is unavailable, so retain the
      // complete approximate mark rather than showing partial exact geometry.
      if (overlapStart - coveredUntil > 1) return null;
      const localStart = overlapStart - run.start;
      const localEnd = overlapEnd - run.start;
      const node = run.element.firstChild;
      if (!(node instanceof Text) || run.element.childNodes.length !== 1 || localEnd <= localStart) return null;
      const rawStart = run.charStarts[localStart];
      const rawEnd = run.charEnds[localEnd - 1];
      if (rawStart === undefined || rawEnd === undefined || rawEnd <= rawStart || rawEnd > node.length) return null;
      const range = (this.mobileRuntime ? this.containerEl.ownerDocument : document).createRange();
      range.setStart(node, rawStart);
      range.setEnd(node, rawEnd);
      for (const clientRect of Array.from(range.getClientRects())) {
        const left = Math.max(clientRect.left, stageRect.left);
        const right = Math.min(clientRect.right, stageRect.right);
        const top = Math.max(clientRect.top, stageRect.top);
        const bottom = Math.min(clientRect.bottom, stageRect.bottom);
        if (right <= left || bottom <= top) continue;
        rects.push({
          x: (left - stageRect.left) / stageRect.width,
          y: (top - stageRect.top) / stageRect.height,
          width: (right - left) / stageRect.width,
          height: (bottom - top) / stageRect.height,
        });
      }
      coveredUntil = overlapEnd;
    }
    if (end - coveredUntil > 1 || !rects.length) return null;
    return this.coalesceSelectionRects(rects);
  }

  private clearSearchFlashes(): void {
    this.rootEl?.querySelectorAll(".is-search-flash").forEach(element => element.classList.remove("is-search-flash"));
    this.searchHitsByPage.clear();
    this.activeSearchHit = null;
    for (const state of this.pages.values()) state.searchHost?.empty();
  }

  private closeSelectionPalette(): void {
    this.selectionPalette?.remove();
    this.selectionPalette = null;
    this.selection = null;
    if (this.mobileRuntime) this.containerEl.ownerDocument.defaultView?.getSelection()?.removeAllRanges();
    else window.getSelection()?.removeAllRanges();
  }

  private closeEditor(): void {
    if (this.mobileRuntime) {
      const active = this.containerEl.ownerDocument.activeElement;
      if (active instanceof HTMLElement && this.editor?.contains(active)) active.blur();
    }
    this.editor?.remove();
    this.editor = null;
    if (this.inspector?.classList.contains("is-open")) this.refreshInspector();
  }

  /** The picture of an area belongs to its first part, so every part of a multi-page area shows the same picture. */
  private areaImageSrc(annotation: PdfAnnotation): string {
    const file = this.areaImageFile(annotation.groupId || annotation.id);
    return file ? this.app.vault.getResourcePath(file) : "";
  }

  /** An area's picture, found by its file name wherever it is in the vault. */
  private areaImageFile(id: string): TFile | null {
    return this.app.metadataCache.getFirstLinkpathDest(areaImageName(id), this.bundleFile?.path ?? "");
  }

  /**
   * Saves an area's picture: over the existing file if there is one, else
   * where Obsidian's "Default location for new attachments" setting puts
   * attachments of this PDF's sidecar note (or of the PDF, before it has one).
   */
  private async saveAreaImage(id: string, data: ArrayBuffer): Promise<void> {
    const existing = this.areaImageFile(id);
    if (existing) {
      await this.app.vault.modifyBinary(existing, data);
      return;
    }
    const pdf = this.bundleFile;
    const source = (pdf ? await existingSidecarPath(this.app.vault, pdf, this.sidecarLookup()) : null) ?? pdf?.path ?? "";
    const path = await this.app.fileManager.getAvailablePathForAttachment(areaImageName(id), source);
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (folder) await ensureFolder(this.app.vault, folder);
    await this.app.vault.createBinary(path, data);
  }

  /** The page under a screen point, with the point in that page's 0–1 coordinates; gaps count as the nearest page. */
  private areaPointAt(clientX: number, clientY: number): AreaPoint | null {
    let best: { state: PageState; distance: number } | null = null;
    for (const state of this.pages.values()) {
      if (!state.mounted || !state.stage) continue;
      const bounds = state.stage.getBoundingClientRect();
      if (!bounds.height) continue;
      const distance = clientY < bounds.top ? bounds.top - clientY : clientY > bounds.bottom ? clientY - bounds.bottom : 0;
      if (!best || distance < best.distance) best = { state, distance };
      if (!distance) break;
    }
    if (!best?.state.stage) return null;
    const bounds = best.state.stage.getBoundingClientRect();
    return {
      page: best.state.pageNumber,
      x: clamp((clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((clientY - bounds.top) / bounds.height, 0, 1),
    };
  }

  /** The parts of the box from one corner to the other, one per page it crosses. */
  private areaPieces(from: AreaPoint, to: AreaPoint): AreaPiece[] {
    const [top, bottom] = from.page < to.page || (from.page === to.page && from.y <= to.y) ? [from, to] : [to, from];
    const x = Math.min(from.x, to.x);
    const width = Math.abs(from.x - to.x);
    const pieces: AreaPiece[] = [];
    for (let page = top.page; page <= bottom.page; page++) {
      const y = page === top.page ? top.y : 0;
      const end = page === bottom.page ? bottom.y : 1;
      if (end > y) pieces.push({ page, rect: { x, y, width, height: end - y } });
    }
    return pieces;
  }

  private beginAreaDraft(event: PointerEvent): void {
    if (event.button !== 0 || this.areaDraft) return;
    const start = this.pageStateFromEvent(event) ? this.areaPointAt(event.clientX, event.clientY) : null;
    if (!start) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeSelectionPalette();
    this.closeEditor();
    const draft: AreaDraft = { pointerId: event.pointerId, start, end: start, boxes: new Map(), clientX: event.clientX, clientY: event.clientY, scrollFrame: 0 };
    this.areaDraft = draft;
    const host = this.pagesEl;
    host.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== draft.pointerId) return;
      draft.clientX = moveEvent.clientX;
      draft.clientY = moveEvent.clientY;
      this.updateAreaDraft();
    };
    // Scroll while the pointer is held near the top or bottom edge, so a box can reach further pages.
    const autoScroll = () => {
      if (this.areaDraft !== draft) return;
      const bounds = this.scrollEl.getBoundingClientRect();
      const edge = 48;
      const speed = draft.clientY < bounds.top + edge ? -(bounds.top + edge - draft.clientY) : draft.clientY > bounds.bottom - edge ? draft.clientY - (bounds.bottom - edge) : 0;
      if (speed) {
        this.scrollEl.scrollTop += clamp(speed, -edge, edge) / 2;
        this.updateAreaDraft();
      }
      draft.scrollFrame = window.requestAnimationFrame(autoScroll);
    };
    draft.scrollFrame = window.requestAnimationFrame(autoScroll);
    const finish = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== draft.pointerId) return;
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", finish);
      host.removeEventListener("pointercancel", finish);
      if (host.hasPointerCapture(endEvent.pointerId)) host.releasePointerCapture(endEvent.pointerId);
      draft.clientX = endEvent.clientX;
      draft.clientY = endEvent.clientY;
      if (endEvent.type === "pointerup") this.updateAreaDraft();
      const pieces = endEvent.type === "pointerup" ? this.areaPieces(draft.start, draft.end) : [];
      this.cancelAreaDraft();
      // The click that follows the drag must not open an annotation.
      this.suppressNextAnnotationClick = true;
      window.setTimeout(() => { this.suppressNextAnnotationClick = false; }, 400);
      // Ignore taps and tiny drags.
      let widthPx = 0;
      let heightPx = 0;
      for (const piece of pieces) {
        const bounds = this.pages.get(piece.page)?.stage?.getBoundingClientRect();
        if (!bounds) continue;
        widthPx = Math.max(widthPx, piece.rect.width * bounds.width);
        heightPx += piece.rect.height * bounds.height;
      }
      if (!pieces.length || widthPx < 8 || heightPx < 8) return;
      this.toggleAreaMode(false);
      this.showAreaPalette(pieces, endEvent.clientX, endEvent.clientY);
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", finish);
    host.addEventListener("pointercancel", finish);
    this.updateAreaDraft();
  }

  private updateAreaDraft(): void {
    const draft = this.areaDraft;
    if (!draft) return;
    draft.end = this.areaPointAt(draft.clientX, draft.clientY) ?? draft.end;
    this.drawAreaOutlines(draft.boxes, this.areaPieces(draft.start, draft.end));
  }

  /** Shows a dashed outline for each part of the box, reusing `boxes` and removing parts no longer covered. */
  private drawAreaOutlines(boxes: Map<number, HTMLElement>, pieces: AreaPiece[]): void {
    const pages = new Set(pieces.map(piece => piece.page));
    for (const [page, box] of boxes) {
      if (pages.has(page)) continue;
      box.remove();
      boxes.delete(page);
    }
    for (const piece of pieces) {
      const host = this.pages.get(piece.page)?.markHost;
      if (!host) continue;
      let box = boxes.get(piece.page);
      if (!box || !box.isConnected) {
        box = host.createDiv({ cls: "lumod-area-draft" });
        boxes.set(piece.page, box);
      }
      box.style.left = `${piece.rect.x * 100}%`;
      box.style.top = `${piece.rect.y * 100}%`;
      box.style.width = `${piece.rect.width * 100}%`;
      box.style.height = `${piece.rect.height * 100}%`;
    }
  }

  private cancelAreaDraft(): void {
    const draft = this.areaDraft;
    if (!draft) return;
    window.cancelAnimationFrame(draft.scrollFrame);
    for (const box of draft.boxes.values()) box.remove();
    this.areaDraft = null;
  }

  /** Color choice for a freshly drawn area, shown where the drag ended. */
  private showAreaPalette(pieces: AreaPiece[], clientX: number, clientY: number): void {
    this.selectionPalette?.remove();
    const palette = this.detachedDocument().body.createDiv({ cls: "lumod-selection-palette lumod-area-palette" });
    this.prepareDetachedSurface(palette);
    this.selectionPalette = palette;
    const outlines = new Map<number, HTMLElement>();
    this.drawAreaOutlines(outlines, pieces);
    // The outlines go away with the palette, whichever way it closes.
    new MutationObserver((_, observer) => {
      if (palette.isConnected) return;
      for (const box of outlines.values()) box.remove();
      observer.disconnect();
    }).observe(palette.parentElement ?? palette, { childList: true });
    let pendingColor: string = MARK_COLORS[0];
    const colors = palette.createDiv({ cls: "lumod-color-row" });
    const chips: HTMLButtonElement[] = [];
    for (const color of this.paletteColors()) {
      const chip = colors.createEl("button", { cls: "lumod-color-chip", attr: { "aria-label": `Choose ${colorName(color, this.colorNames)}` } });
      chip.style.setProperty("--mark-color", color);
      chip.classList.toggle("is-active", color === pendingColor);
      chip.addEventListener("click", event => {
        event.stopPropagation();
        pendingColor = color;
        for (const item of chips) item.classList.toggle("is-active", item === chip);
      });
      chips.push(chip);
    }
    const actions = palette.createDiv({ cls: "lumod-style-row lumod-selection-styles" });
    actions.append(iconButton("crop", "Save area", () => void this.commitArea(pieces, pendingColor, false)));
    actions.append(iconButton("message-square", "Save area and add a note", () => void this.commitArea(pieces, pendingColor, true)));
    actions.append(iconButton("x", "Cancel", () => this.closeSelectionPalette()));
    actions.lastElementChild?.addClass("lumod-palette-close");
    if (this.mobileRuntime) return;
    const width = palette.offsetWidth || 300;
    palette.style.left = `${clamp(clientX - width / 2, 12, window.innerWidth - width - 12)}px`;
    palette.style.top = `${clamp(clientY + 12, 12, window.innerHeight - 96)}px`;
  }

  /**
   * Saves the area's picture, then the annotation (one part per page, grouped
   * like a highlight across a page break), so the sidecar never refers to a
   * missing picture.
   */
  private async commitArea(pieces: AreaPiece[], color: string, openEditor: boolean): Promise<void> {
    this.closeSelectionPalette();
    if (!this.bundle || !this.pdfDocument || !pieces.length) return;
    const bundle = this.bundle;
    const quote = pieces.map(piece => this.textInArea(piece)).filter(Boolean).join(" ");
    const parts = pieces.map(piece => {
      const annotation = newAnnotation(piece.page, [piece.rect], quote, color, "box");
      annotation.kind = "area";
      return annotation;
    });
    const first = parts[0];
    for (const part of parts.slice(1)) part.groupId = first.id;
    try {
      const image = await this.renderAreaImage(this.pdfDocument, pieces);
      await this.saveAreaImage(first.id, image);
    } catch (error) {
      console.error("Could not save the area picture", error);
      new Notice("Could not save a picture of the area. The area is still marked.", 6000);
    }
    if (bundle !== this.bundle) return;
    for (const part of parts) {
      this.index.put(part);
      bundle.repository.queue({ op: "put", annotation: part });
    }
    for (const piece of pieces) this.renderMarks(piece.page);
    this.refreshInspector();
    if (!openEditor) return;
    const mark = this.pages.get(first.page)?.markHost?.querySelector<HTMLElement>(`[data-annotation-id="${first.id}"]`);
    if (mark) this.openEditor(first, mark);
  }

  /** The text-layer text whose centre lies inside one part of an area, so areas are searchable. */
  private textInArea(piece: AreaPiece): string {
    const state = this.pages.get(piece.page);
    if (!state?.stage || !state.textHost) return "";
    const rect = piece.rect;
    const bounds = state.stage.getBoundingClientRect();
    const words: string[] = [];
    for (const span of Array.from(state.textHost.querySelectorAll("span"))) {
      if (span.querySelector("span")) continue;
      const box = span.getBoundingClientRect();
      const x = (box.left + box.width / 2 - bounds.left) / bounds.width;
      const y = (box.top + box.height / 2 - bounds.top) / bounds.height;
      if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) words.push(span.textContent ?? "");
    }
    return words.join(" ").replace(/\s+/g, " ").trim().slice(0, 4000);
  }

  /** Renders the parts of an area at one scale and stacks them top to bottom into one PNG. */
  private async renderAreaImage(pdfDocument: PDFDocumentProxy, pieces: AreaPiece[]): Promise<ArrayBuffer> {
    const parts = await Promise.all(pieces.map(async piece => {
      const page = await pdfDocument.getPage(piece.page);
      const base = page.getViewport({ scale: 1 });
      return { piece, page, width: Math.max(1, piece.rect.width * base.width), height: Math.max(1, piece.rect.height * base.height) };
    }));
    const areaWidth = Math.max(...parts.map(part => part.width));
    const areaHeight = parts.reduce((total, part) => total + part.height, 0);
    // About 1600px wide, at least 1.5× and at most 4× the PDF size, and no more than 8 megapixels.
    const scale = Math.min(clamp(1600 / areaWidth, 1.5, 4), Math.sqrt(8_000_000 / (areaWidth * areaHeight)));
    // PDF.js paints its whole canvas white first, so each part gets its own canvas.
    const bands: HTMLCanvasElement[] = [];
    for (const { piece, page, width, height } of parts) {
      const viewport = page.getViewport({ scale });
      const band = createEl("canvas");
      band.width = Math.max(1, Math.round(width * scale));
      band.height = Math.max(1, Math.round(height * scale));
      const bandContext = band.getContext("2d");
      if (!bandContext) throw new Error("Canvas is unavailable");
      await page.render({
        canvasContext: bandContext,
        viewport,
        transform: [1, 0, 0, 1, -piece.rect.x * viewport.width, -piece.rect.y * viewport.height],
      }).promise;
      bands.push(band);
    }
    if (bands.length === 1) return this.canvasPng(bands[0]);
    const canvas = createEl("canvas");
    canvas.width = Math.max(...bands.map(band => band.width));
    canvas.height = bands.reduce((total, band) => total + band.height, 0);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    let top = 0;
    for (const band of bands) {
      context.drawImage(band, 0, top);
      top += band.height;
    }
    return this.canvasPng(canvas);
  }

  private async canvasPng(canvas: HTMLCanvasElement): Promise<ArrayBuffer> {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not encode the picture");
    return blob.arrayBuffer();
  }

  private placePageNote(event: MouseEvent, state: PageState): void {
    if (!this.bundle || !state.stage) return;
    const bounds = state.stage.getBoundingClientRect();
    const markerWidth = 0.034;
    const markerHeight = markerWidth * (bounds.width / Math.max(1, bounds.height));
    const x = clamp((event.clientX - bounds.left) / bounds.width - markerWidth / 2, 0, 1 - markerWidth);
    const y = clamp((event.clientY - bounds.top) / bounds.height - markerHeight / 2, 0, 1 - markerHeight);
    const annotation = newPageNote(state.pageNumber, x, y, MARK_COLORS[0]);
    annotation.rects[0].height = markerHeight;
    this.index.put(annotation);
    this.bundle.repository.queue({ op: "put", annotation });
    this.renderMarks(state.pageNumber);
    this.refreshInspector();
    this.togglePageNotePlacement();
    const mark = state.markHost?.querySelector<HTMLElement>(`[data-annotation-id="${annotation.id}"]`);
    if (mark) this.openEditor(annotation, mark);
  }

  async importLegacyAnnotations(force = true, expectedGeneration = this.documentGeneration): Promise<number> {
    if (!this.bundle || !this.file || !this.pdfDocument) return 0;
    if (expectedGeneration !== this.documentGeneration) return 0;
    const bundle = this.bundle;
    const file = this.file;
    const pdfDocument = this.pdfDocument;
    const index = this.index;
    const markerPath = `${bundle.folder}/legacy-import-v2.json`;
    if (!force && await this.app.vault.adapter.exists(markerPath)) return 0;
    if (expectedGeneration !== this.documentGeneration) return 0;
    const records = await loadLegacyAnnotations(this.app.vault, bundle.hash, file.path);
    if (expectedGeneration !== this.documentGeneration) return 0;
    const quoteRecords = await this.loadQuoteSidecars(file, expectedGeneration);
    if (expectedGeneration !== this.documentGeneration) return 0;
    let imported = 0;
    const affectedPages = new Set<number>();
    for (const record of records) {
      if (expectedGeneration !== this.documentGeneration) return imported;
      let annotation: PdfAnnotation | null = null;
      try { annotation = await this.convertLegacyAnnotation(record, pdfDocument); } catch { /* malformed legacy geometry is skipped independently */ }
      if (expectedGeneration !== this.documentGeneration) return imported;
      if (!annotation || index.get(annotation.id)) continue;
      index.put(annotation);
      bundle.repository.queue({ op: "put", annotation });
      affectedPages.add(annotation.page);
      imported++;
      if (imported % 50 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    }
    if (quoteRecords.length) {
      const quoteIndex = await this.buildQuoteDocumentIndex(pdfDocument, expectedGeneration);
      if (expectedGeneration !== this.documentGeneration) return imported;
      const seen = new Set(index.all().map(item => `${item.page}\u0000${this.normalizeQuote(item.quote)}`));
      for (const record of quoteRecords) {
        if (expectedGeneration !== this.documentGeneration) return imported;
        const anchors = this.anchorQuoteRecord(quoteIndex, record);
        for (let anchorIndex = 0; anchorIndex < anchors.length; anchorIndex++) {
          const anchor = anchors[anchorIndex];
          const quote = record.exact.replace(/\s+/g, " ").trim();
          const duplicateKey = `${anchor.page}\u0000${this.normalizeQuote(quote)}`;
          if (seen.has(duplicateKey)) continue;
          seen.add(duplicateKey);
          const id = `legacy-quote-${this.stableKey(JSON.stringify([quote, anchor.page, anchorIndex]))}`;
          if (index.get(id)) continue;
          const annotation: PdfAnnotation = {
            id,
            kind: "text",
            page: anchor.page,
            rects: anchor.rects,
            quote,
            note: record.note ?? "",
            tags: record.tags,
            color: MARK_COLORS[0],
            style: "highlight",
            createdAt: record.createdAt,
            updatedAt: record.createdAt,
          };
          index.put(annotation);
          bundle.repository.queue({ op: "put", annotation });
          affectedPages.add(annotation.page);
          imported++;
        }
        if (imported > 0 && imported % 50 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
      }
    }
    if (imported) await bundle.repository.checkpoint(index);
    if (expectedGeneration !== this.documentGeneration) return imported;
    await this.app.vault.adapter.write(markerPath, JSON.stringify({ imported, at: new Date().toISOString() }, null, 2));
    for (const page of affectedPages) this.renderMarks(page);
    this.refreshInspector();
    if (force) new Notice(imported ? `Imported ${imported} legacy annotation${imported === 1 ? "" : "s"}.` : "No new legacy annotations found.");
    return imported;
  }

  private async convertLegacyAnnotation(record: LegacyAnnotationRecord, pdfDocument: PDFDocumentProxy): Promise<PdfAnnotation | null> {
    const zeroBasedPage = Number(record.page);
    if (!Number.isFinite(zeroBasedPage)) return null;
    const page = clamp(Math.trunc(zeroBasedPage) + 1, 1, pdfDocument.numPages);
    const style = this.legacyStyle(record.style);
    const color = typeof record.color === "string" && record.color.trim() ? record.color : MARK_COLORS[0];
    const createdAt = record.created && Number.isFinite(Date.parse(record.created)) ? Date.parse(record.created) : Date.now();
    const id = `legacy-${record.id ?? this.legacyRecordKey(record)}`;
    const note = [record.note, record.noteContentCJK].filter(Boolean).join("\n\n");
    const tags = Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === "string") : [];
    if (record.type === "tag" || Number.isFinite(record.tagX) || Number.isFinite(record.tagY)) {
      const x = clamp((Number(record.tagX) || 0) / 100, 0, 0.966);
      const y = clamp((Number(record.tagY) || 0) / 100, 0, 0.966);
      return {
        id, kind: "page-note", page, rects: [{ x, y, width: 0.034, height: 0.034 }],
        quote: "Page note", note, tags, color, style: "comment", createdAt, updatedAt: createdAt,
      };
    }
    const pdfPage = await pdfDocument.getPage(page);
    const viewport = pdfPage.getViewport({ scale: 1 });
    const rects: NormalizedRect[] = [];
    for (const source of record.rects ?? []) {
      const values = [source.x1, source.y1, source.x2, source.y2].map(value => finiteNumber(value, Number.NaN));
      if (values.some(value => !Number.isFinite(value))) continue;
      const converted = rectangleValues(viewport.convertToViewportRectangle(values) as unknown);
      if (!converted) continue;
      const left = Math.min(converted[0], converted[2]);
      const right = Math.max(converted[0], converted[2]);
      const top = Math.min(converted[1], converted[3]);
      const bottom = Math.max(converted[1], converted[3]);
      if (right <= left || bottom <= top) continue;
      rects.push({
        x: clamp(left / viewport.width, 0, 1),
        y: clamp(top / viewport.height, 0, 1),
        width: clamp((right - left) / viewport.width, 0, 1),
        height: clamp((bottom - top) / viewport.height, 0, 1),
      });
    }
    if (!rects.length) return null;
    return {
      id, kind: "text", page, rects, quote: record.text?.trim() || "Imported highlight",
      note, tags, color, style, createdAt, updatedAt: createdAt,
    };
  }

  private legacyStyle(value: string | undefined): MarkStyle {
    if (value === "underline" || value === "strike" || value === "box" || value === "comment") return value;
    if (value === "dashed" || value === "dashed-underline") return "dashed";
    if (value === "dotted" || value === "dotted-underline") return "dotted";
    return "highlight";
  }

  private legacyRecordKey(record: LegacyAnnotationRecord): string {
    return this.stableKey(JSON.stringify([record.page, record.text, record.rects, record.tagX, record.tagY]));
  }

  private stableKey(input: string): string {
    let hash = 2166136261;
    for (let index = 0; index < input.length; index++) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  private normalizeQuote(value: string): string {
    return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
  }

  private async loadQuoteSidecars(file: TFile, expectedGeneration: number): Promise<QuoteAnnotationRecord[]> {
    const targetName = file.name.normalize("NFC").toLowerCase();
    const folder = this.legacyAnnotationFolder.trim().replace(/^\/+|\/+$/g, "");
    const prefix = folder ? `${folder}/`.toLowerCase() : "";
    const records: QuoteAnnotationRecord[] = [];
    for (const note of this.app.vault.getMarkdownFiles()) {
      if (expectedGeneration !== this.documentGeneration) return records;
      if (prefix && !note.path.toLowerCase().startsWith(prefix)) continue;
      const frontmatter = this.app.metadataCache.getFileCache(note)?.frontmatter;
      const cachedTarget: unknown = frontmatter?.["annotation-target"] as unknown;
      const target = firstUnknown(cachedTarget);
      if (target !== undefined) {
        const targetText = typeof target === "string" || typeof target === "number" ? String(target) : "";
        if (comparableFileName(targetText) !== targetName) continue;
      }
      const markdown = await this.app.vault.read(note);
      if (expectedGeneration !== this.documentGeneration) return records;
      if (comparableFileName(annotationTarget(markdown)) !== targetName) continue;
      records.push(...quoteAnnotations(markdown));
      if (records.length % 50 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    }
    return records;
  }

  /**
   * Annotations belong to a PDF's exact contents. When a file at this path had
   * annotations under different contents (it was replaced, re-downloaded or
   * damaged), say so, since the panel would otherwise just look empty.
   */
  private async warnIfContentsChanged(file: TFile, hash: string, generation: number): Promise<void> {
    try {
      const earlier = (await listAnnotationBundles(this.app.vault))
        .filter(item => item.hash !== hash && item.manifest.workingPath === file.path);
      if (!earlier.length || generation !== this.documentGeneration || this.index.size) return;
      const backup = await this.app.vault.adapter.exists(`${earlier[0].folder}/document.pdf`);
      new Notice(
        `${file.name} has changed since it was annotated (the file was last modified ${new Date(file.stat.mtime).toLocaleString()}), so its annotations aren't shown. They are still saved. `
        + "If this is a new version, run \"Copy annotations from another version of this PDF\". "
        + "If the file is damaged (blank pages), put back a good copy and they will reappear"
        + (backup ? ", or use \"Restore a backed-up PDF\"." : "."),
        0,
      );
    } catch (error) {
      console.error("Could not check for earlier annotations", error);
    }
  }

  /** Lets the user pick another annotated PDF (an earlier version of this one) and copies its annotations here. */
  async chooseVersionToCopy(): Promise<void> {
    if (!this.bundle || !this.bundleFile) return;
    const current = this.bundle.hash;
    const file = this.bundleFile;
    const bundles = (await listAnnotationBundles(this.app.vault)).filter(item => item.hash !== current);
    if (!bundles.length) {
      new Notice("No other annotated PDFs were found.");
      return;
    }
    // Likely earlier versions first: the same name, then names sharing the most words.
    const words = (name: string) => new Set(name.toLowerCase().replace(/\.pdf$/, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean));
    const mine = words(file.name);
    const similarity = (item: AnnotationBundleInfo) => {
      if (item.manifest.workingPath === file.path || item.manifest.originalName === file.name) return 1000;
      let shared = 0;
      for (const word of words(item.manifest.originalName)) if (mine.has(word)) shared++;
      return shared;
    };
    bundles.sort((a, b) => similarity(b) - similarity(a) || b.manifest.updatedAt.localeCompare(a.manifest.updatedAt));
    new VersionPickerModal(this, bundles, item => {
      void this.copyAnnotationsFromVersion(item).catch(error => {
        console.error("Could not copy annotations from the other version", error);
        new Notice(`Could not copy annotations: ${error instanceof Error ? error.message : String(error)}`, 8000);
      });
    }).open();
  }

  /**
   * Copies another version's annotations onto this PDF. Text highlights are
   * found again by their wording (nearest to their old page); areas and page
   * notes keep their place on the same page. Highlights whose text is not in
   * this version become page notes holding the old text, so nothing is lost.
   */
  private async copyAnnotationsFromVersion(source: AnnotationBundleInfo): Promise<void> {
    if (!this.bundle || !this.pdfDocument) return;
    const bundle = this.bundle;
    const pdfDocument = this.pdfDocument;
    const generation = this.documentGeneration;
    const progress = new Notice("Matching annotations to this version…", 0);
    try {
      const repository = new AnnotationRepository(this.app.vault, source.folder, source.hash, source.manifest.workingPath);
      const old = await repository.load();
      const [names, order, extras, layout] = await Promise.all([repository.loadColorNames(), repository.loadColorOrder(), repository.loadExtraColors(), repository.loadNoteLayout()]);
      const document = await this.buildQuoteDocumentIndex(pdfDocument, generation);
      if (generation !== this.documentGeneration || bundle !== this.bundle) return;
      const compact = compactText(document);
      const pageCount = pdfDocument.numPages;
      const existing = new Set(this.index.logicalAll().map(item => this.versionCopyKey(item)));
      const created: PdfAnnotation[] = [];
      const areas: Array<{ id: string; pieces: AreaPiece[] }> = [];
      let copied = 0;
      let unmatched = 0;
      let skipped = 0;
      const now = Date.now();
      const keep = (anchor: PdfAnnotation, page: number, rects: NormalizedRect[], extra: Partial<PdfAnnotation> = {}): PdfAnnotation => ({
        ...anchor, id: crypto.randomUUID(), groupId: undefined, page, rects, updatedAt: now, tags: anchor.tags.slice(), ...extra,
      });
      for (const anchor of old.logicalAll()) {
        if (existing.has(this.versionCopyKey(anchor))) {
          skipped++;
          continue;
        }
        const members = old.inGroup(anchor.id).sort((a, b) => a.page - b.page || (a.rects[0]?.y ?? 0) - (b.rects[0]?.y ?? 0));
        const note = members.find(item => item.note.trim())?.note ?? anchor.note;
        const tags = members.find(item => item.tags.length)?.tags ?? anchor.tags;
        const base = { ...anchor, note, tags };
        if (anchor.kind === "page-note" || anchor.kind === "area") {
          // Same place on the same page; a page that no longer exists makes it unmatched.
          if (members.some(item => item.page > pageCount)) {
            created.push(this.unmatchedNote(base, Math.min(anchor.page, pageCount), anchor.kind === "area" ? "this area's page" : "this note's page", now));
            unmatched++;
            continue;
          }
          const parts = members.map(item => keep(base, item.page, item.rects.map(rect => ({ ...rect }))));
          for (const part of parts.slice(1)) part.groupId = parts[0].id;
          created.push(...parts);
          if (anchor.kind === "area") areas.push({ id: parts[0].id, pieces: parts.map(part => ({ page: part.page, rect: part.rects[0] })) });
          copied++;
          continue;
        }
        // Text: find each distinct quote of the annotation (usually one, shared by all its pages).
        const quotes: Array<{ quote: string; page: number; y: number }> = [];
        for (const item of members) {
          if (item.quote.trim() && !quotes.some(entry => entry.quote === item.quote)) quotes.push({ quote: item.quote, page: item.page, y: item.rects[0]?.y ?? 0 });
        }
        const parts: PdfAnnotation[] = [];
        const missing: string[] = [];
        for (const entry of quotes) {
          const found = locateQuote(document, compact, entry.quote, entry.page, entry.y);
          if (!found) {
            missing.push(entry.quote);
            continue;
          }
          for (const part of found) parts.push(keep(base, part.page, this.coalesceSelectionRects(part.rects), { quote: entry.quote }));
        }
        if (parts.length) {
          for (const part of parts.slice(1)) part.groupId = parts[0].id;
          created.push(...parts);
          copied++;
        }
        if (missing.length || !parts.length) {
          created.push(this.unmatchedNote({ ...base, quote: missing.join(" … ") || anchor.quote }, Math.min(anchor.page, pageCount), "this highlight", now));
          unmatched++;
        }
        if (created.length % 200 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
      }
      if (generation !== this.documentGeneration || bundle !== this.bundle) return;
      // Area pictures are taken again from this version.
      for (const area of areas) {
        try {
          await this.saveAreaImage(area.id, await this.renderAreaImage(pdfDocument, area.pieces));
        } catch (error) {
          console.error("Could not save an area picture", error);
        }
      }
      if (generation !== this.documentGeneration || bundle !== this.bundle) return;
      for (const annotation of created) {
        this.index.put(annotation);
        bundle.repository.queue({ op: "put", annotation });
      }
      await this.mergeVersionColors(names, order, extras);
      if (layout && !this.noteLayout) await this.rememberNoteLayout(layout);
      for (const state of this.mountedPages) this.renderMarks(state.pageNumber);
      this.refreshInspector();
      const parts = [`Copied ${copied} annotation${copied === 1 ? "" : "s"} from ${source.manifest.originalName}.`];
      if (unmatched) parts.push(`${unmatched} couldn't be matched and were kept as page notes tagged #unmatched.`);
      if (skipped) parts.push(`${skipped} were already here and were skipped.`);
      new Notice(parts.join(" "), 10000);
    } finally {
      progress.hide();
    }
  }

  /** Identifies an annotation's content, so copying the same version twice adds nothing new. */
  private versionCopyKey(item: PdfAnnotation): string {
    return `${item.color}\u0000${item.createdAt}\u0000${item.quote.replace(/\s+/g, " ").trim()}`;
  }

  /** A page note standing in for an annotation that could not be placed in this version. */
  private unmatchedNote(old: PdfAnnotation, page: number, what: string, now: number): PdfAnnotation {
    const y = clamp(old.rects[0]?.y ?? 0.05, 0, 0.95);
    const quote = old.kind === "text" ? old.quote.replace(/\s+/g, " ").trim() : "";
    const lines = [`Not found in this version (${what}).`];
    if (quote) lines.push(`Highlighted: "${quote}"`);
    if (old.note.trim()) lines.push("", old.note.trim());
    const note = newPageNote(page, 0.01, y, old.color);
    // Same createdAt and quote as the original, so copying again skips it.
    return { ...note, quote: old.quote, note: lines.join("\n"), tags: Array.from(new Set([...old.tags, "unmatched"])), createdAt: old.createdAt, updatedAt: now };
  }

  /** Adds the other version's color names, order and added colors where this PDF has none of its own. */
  private async mergeVersionColors(names: ColorNames, order: string[], extras: string[]): Promise<void> {
    if (!this.bundle) return;
    const mergedNames = { ...names, ...this.colorNames };
    const mergedExtras = Array.from(new Set([...this.extraColors, ...extras])).slice(0, MAX_EXTRA_COLORS);
    const mergedOrder = this.colorOrder.length ? this.colorOrder : order;
    if (Object.keys(mergedNames).length !== Object.keys(this.colorNames).length) {
      this.colorNames = mergedNames;
      this.colorNamesVersion++;
      await this.bundle.repository.saveColorNames(mergedNames);
    }
    if (mergedExtras.length !== this.extraColors.length) {
      this.extraColors = mergedExtras;
      await this.bundle.repository.saveExtraColors(mergedExtras);
    }
    if (mergedOrder !== this.colorOrder) {
      this.colorOrder = mergedOrder;
      await this.bundle.repository.saveColorOrder(mergedOrder);
    }
  }

  private async buildQuoteDocumentIndex(pdfDocument: PDFDocumentProxy, expectedGeneration: number): Promise<QuoteDocumentIndex> {
    let text = "";
    const pages: QuotePageIndex[] = [];
    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
      if (expectedGeneration !== this.documentGeneration) return { text, pages };
      if (pageNumber > 1) text += "\f";
      const start = text.length;
      const page = await pdfDocument.getPage(pageNumber);
      if (expectedGeneration !== this.documentGeneration) return { text, pages };
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      if (expectedGeneration !== this.documentGeneration) return { text, pages };
      const spans: QuoteTextSpan[] = [];
      let hasText = false;
      for (const raw of content.items) {
        if (!isPdfTextItem(raw)) continue;
        const item = raw;
        const value = this.normalizeQuote(item.str ?? "");
        if (!value) continue;
        if (hasText) text += " ";
        hasText = true;
        const itemStart = text.length;
        text += value;
        const transform: unknown[] = item.transform;
        const x = finiteNumber(transform[4]);
        const y = finiteNumber(transform[5]);
        const width = Math.max(finiteNumber(item.width), 1);
        const height = Math.max(finiteNumber(item.height, Math.hypot(finiteNumber(transform[2]), finiteNumber(transform[3]))), 1);
        const converted = rectangleValues(viewport.convertToViewportRectangle([x, y, x + width, y + height]));
        if (!converted) continue;
        const left = Math.min(converted[0], converted[2]);
        const right = Math.max(converted[0], converted[2]);
        const top = Math.min(converted[1], converted[3]);
        const bottom = Math.max(converted[1], converted[3]);
        spans.push({
          start: itemStart,
          end: text.length,
          rect: {
            x: clamp(left / viewport.width, 0, 1),
            y: clamp(top / viewport.height, 0, 1),
            width: clamp((right - left) / viewport.width, 0, 1),
            height: clamp((bottom - top) / viewport.height, 0, 1),
          },
        });
      }
      pages.push({ page: pageNumber, start, end: text.length, spans });
      if (pageNumber % 5 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    }
    return { text, pages };
  }

  private anchorQuoteRecord(index: QuoteDocumentIndex, record: QuoteAnnotationRecord): Array<{ page: number; rects: NormalizedRect[] }> {
    const exact = this.normalizeQuote(record.exact);
    if (!exact) return [];
    const prefix = record.prefix ? this.normalizeQuote(record.prefix) : "";
    const suffix = record.suffix ? this.normalizeQuote(record.suffix) : "";
    const candidates: Array<{ page: number; rects: NormalizedRect[]; context: boolean }> = [];
    let from = 0;
    while (candidates.length < 500) {
      const matchStart = index.text.indexOf(exact, from);
      if (matchStart < 0) break;
      const matchEnd = matchStart + exact.length;
      const page = this.pageAtOffset(index.pages, matchStart);
      if (page && matchEnd <= page.end) {
        const rects = page.spans.filter(span => span.end > matchStart && span.start < matchEnd).map(span => {
          const overlapStart = Math.max(span.start, matchStart);
          const overlapEnd = Math.min(span.end, matchEnd);
          const length = Math.max(1, span.end - span.start);
          const startRatio = (overlapStart - span.start) / length;
          const widthRatio = (overlapEnd - overlapStart) / length;
          return { ...span.rect, x: span.rect.x + span.rect.width * startRatio, width: span.rect.width * widthRatio };
        }).filter(rect => rect.width > 0 && rect.height > 0);
        const before = index.text.slice(Math.max(page.start, matchStart - prefix.length), matchStart);
        const after = index.text.slice(matchEnd, Math.min(page.end, matchEnd + suffix.length));
        if (rects.length) candidates.push({ page: page.page, rects, context: (!prefix || before.endsWith(prefix)) && (!suffix || after.startsWith(suffix)) });
      }
      from = matchStart + Math.max(1, exact.length);
    }
    const contextual = candidates.filter(candidate => candidate.context);
    return (contextual.length ? contextual : candidates).map(({ page, rects }) => ({ page, rects }));
  }

  private pageAtOffset(pages: QuotePageIndex[], offset: number): QuotePageIndex | null {
    let low = 0;
    let high = pages.length - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const page = pages[middle];
      if (offset < page.start) high = middle - 1;
      else if (offset >= page.end) low = middle + 1;
      else return page;
    }
    return null;
  }

  private async teardownDocument(invalidate = true): Promise<void> {
    this.closeLookupPanel();
    window.clearTimeout(this.externalReloadTimer);
    if (invalidate) this.documentGeneration++;
    this.readerReady = false;
    this.observer?.disconnect();
    this.observer = null;
    this.pendingPageMounts.length = 0;
    this.queuedPageMounts.clear();
    window.cancelAnimationFrame(this.currentPageRaf);
    window.cancelAnimationFrame(this.inspectorRaf);
    window.cancelAnimationFrame(this.outlineRenderRaf);
    window.cancelAnimationFrame(this.outlineFocusRaf);
    window.clearTimeout(this.scrollIdleTimer);
    window.clearTimeout(this.pagePreviewTimer);
    window.clearTimeout(this.pageDetailTimer);
    window.clearTimeout(this.selectionChangeTimer);
    window.clearTimeout(this.mobileResizeTimer);
    window.clearTimeout(this.mobileKeyboardProbeTimer);
    window.clearTimeout(this.outlineFilterTimer);
    this.cancelMobileLongPress();
    this.scrollIdleTimer = 0;
    this.pagePreviewTimer = 0;
    this.pagePreviewReadyAt = 0;
    this.pageDetailTimer = 0;
    this.selectionChangeTimer = 0;
    this.mobileResizeTimer = 0;
    this.mobileKeyboardProbeTimer = 0;
    this.outlineFilterTimer = 0;
    this.outlineRenderRaf = 0;
    this.outlineFocusRaf = 0;
    this.activeOutlineId = null;
    this.outlineItemById.clear();
    this.outlineValidationTasks.clear();
    this.mobileKeyboardProbeCount = 0;
    this.mobilePanelHeight = 0;
    this.pageDetailReadyAt = 0;
    this.isScrolling = false;
    this.mobileSuspended = false;
    for (const state of this.pages.values()) {
      state.wanted = false;
      state.mounted = false;
      state.renderTask?.cancel?.();
      state.textTask?.cancel?.();
      state.renderTask = undefined;
      state.textTask = undefined;
      try { state.page?.cleanup?.(); } catch { /* page resources may already be released */ }
      state.page = undefined;
      state.renderGeneration++;
      state.textGeneration++;
      state.markGeneration++;
      if (state.markFrame) window.cancelAnimationFrame(state.markFrame);
      if (state.unmountTimer) window.clearTimeout(state.unmountTimer);
      if (state.textTimer) window.clearTimeout(state.textTimer);
      this.releasePageLayers(state);
    }
    this.pages.clear();
    this.mountedPages.clear();
    this.pageNotePlacement = false;
    this.pageNoteButton = null;
    this.areaMode = false;
    this.areaDraft = null;
    this.areaButton = null;
    this.outlineButton = null;
    this.themeButton = null;
    this.outlineEntries = [];
    this.pageTextCache.clear();
    this.pageTextCacheChars = 0;
    this.pageTextCacheSpans = 0;
    this.inspectorCache = [];
    this.inspectorCacheRevision = -1;
    this.inspectorCacheKey = "";
    this.filterBarKey = "";
    this.filters = { ...DEFAULT_FILTERS };
    this.outlineSections = [];
    this.closeSelectionPalette();
    this.finishExtension();
    this.closeEditor();
    // An update still waiting for Sync is left to the background sweep, which sees this PDF's changed journal.
    if (this.sidecarTimer) {
      window.clearTimeout(this.sidecarTimer);
      if (syncSettled()) await this.syncSidecar();
      this.sidecarTimer = 0;
    }
    if (this.bundle) {
      this.bundle.repository.onChange = null;
      try {
        // Journal writes are incremental and bounded. A full snapshot can be
        // hundreds of megabytes for extreme annotation sets, so closing or
        // switching a PDF must never synchronously rebuild it.
        await this.bundle.repository.flushJournal();
      } catch (error) {
        console.error("Lumen could not flush annotations while closing the PDF", error);
        new Notice("Could not save recent annotation changes.", 8000);
      }
    }
    try { await this.pdfDocument?.destroy?.(); } catch { /* already gone */ }
    try { await Promise.resolve(this.pdfWorker?.destroy?.()); } catch { /* already gone */ }
    this.workerPort?.terminate();
    this.pdfDocument = null;
    this.pdfWorker = null;
    this.workerPort = null;
    this.bundle = null;
    this.bundleFile = null;
    if (this.sidecarOpenButton) this.sidecarOpenButton.hidden = true;
    this.colorNames = {};
    this.colorOrder = [];
    this.noteLayout = null;
    this.extraColors = [];
    this.colorNamesVersion++;
    this.index = new AnnotationIndex();
    this.contentEl.empty();
  }
}

/** Name highlight colors for one PDF, and add, change or remove extra colors. */
/** Picks the annotated PDF (usually an earlier version of this one) to copy annotations from. */
class VersionPickerModal extends FuzzySuggestModal<AnnotationBundleInfo> {
  constructor(view: LumenPdfView, private readonly bundles: AnnotationBundleInfo[], private readonly onChoose: (item: AnnotationBundleInfo) => void) {
    super(view.app);
    this.setPlaceholder("Copy annotations from which PDF?");
  }

  getItems(): AnnotationBundleInfo[] { return this.bundles; }

  getItemText(item: AnnotationBundleInfo): string {
    const date = item.manifest.updatedAt.slice(0, 10);
    return `${item.manifest.originalName} — ${item.manifest.workingPath}${date ? ` (last opened ${date})` : ""}`;
  }

  onChooseItem(item: AnnotationBundleInfo): void { this.onChoose(item); }
}

/** Choose the order of a sidecar note's color headings, then export. */
