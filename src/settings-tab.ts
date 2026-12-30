import { Notice, Plugin, PluginSettingTab, Setting } from "obsidian";
import type { BackgroundTasks } from "./background";
import { runsBackgroundTasks, setRunsBackgroundTasks, syncStatusText } from "./device";
import type { LumenSettings } from "./main";
import { FoldingHeadings } from "./settings-headings";
import { STORAGE_FOLDER } from "./storage";
import type { InterfaceTheme, PdfTheme } from "./view";

/** What the settings page needs from the plugin. */
export interface SettingsHost extends Plugin {
  settings: LumenSettings;
  background: BackgroundTasks;
  updateSetting<K extends keyof LumenSettings>(key: K, value: LumenSettings[K]): Promise<void>;
  setPdfTheme(theme: PdfTheme): Promise<void>;
  setInterfaceTheme(theme: InterfaceTheme): Promise<void>;
}

type ToggleKey = { [K in keyof LumenSettings]: LumenSettings[K] extends boolean ? K : never }[keyof LumenSettings];

export class PdfSettingTab extends PluginSettingTab {
  private readonly headings: FoldingHeadings;

  constructor(private readonly host: SettingsHost, private readonly openExport: () => void) {
    super(host.app, host);
    this.headings = new FoldingHeadings(host.app, ["advanced"]);
  }

  display(): void {
    const { containerEl, headings, host } = this;
    containerEl.empty();
    headings.begin(containerEl);

    const device = headings.add(containerEl, "device", "This device", { desc: "Not synced, so each device can be set differently." });
    const status = () => {
      const last = host.background.lastRun();
      const when = last ? `last run ${new Date(last).toLocaleString()}` : "not run yet on this device";
      return runsBackgroundTasks()
        ? `Status: ${syncStatusText()} · ${when}`
        : "Off on this device. Your changes here are saved and merged by the device that runs background tasks.";
    };
    const background = new Setting(device)
      .setName("Run background tasks on this device")
      .setDesc("Keeps sidecar notes up to date and tidies annotation storage. Turn this on for one always-on computer and off on phones and tablets. Saved on this device only, never synced. Default: on for desktop, off for mobile.");
    const statusRow = new Setting(device).setName("Background status").setDesc(status());
    background.addToggle(toggle => toggle.setValue(runsBackgroundTasks()).onChange(value => {
      setRunsBackgroundTasks(value);
      if (value) void host.background.tick();
      statusRow.setDesc(status());
    }));

    const reading = headings.add(containerEl, "reading", "Reading");
    this.toggle(reading, "defaultViewer", "Make PDF Annotator the default PDF viewer", "Open PDFs in PDF Annotator after the next Obsidian restart.",
      () => new Notice("Restart Obsidian to apply the PDF viewer change."));
    new Setting(reading)
      .setName("PDF theme")
      .setDesc("Use this document theme for every PDF Annotator reader.")
      .addDropdown(dropdown => dropdown
        .addOptions({ light: "Light", sepia: "Sepia", dark: "Dark" })
        .setValue(host.settings.pdfTheme)
        .onChange(value => void host.setPdfTheme(value as PdfTheme)));
    new Setting(reading)
      .setName("Interface theme")
      .setDesc("Theme for PDF Annotator's toolbar, panels, and editors. The PDF pages keep the PDF theme.")
      .addDropdown(dropdown => dropdown
        .addOptions({ dark: "Dark", light: "Light", pdf: "Match PDF theme" })
        .setValue(host.settings.interfaceTheme)
        .onChange(value => void host.setInterfaceTheme(value as InterfaceTheme)));
    this.toggle(reading, "openAnnotationsPanel", "Open the annotations panel automatically", "Show the annotations panel whenever a PDF opens. It stays closed on phones, where it would cover the page.");

    const notes = headings.add(containerEl, "notes", "Highlights in notes");
    this.toggle(notes, "sidecarAutoUpdate", "Add new highlights to the note automatically", "Once a PDF has a note (your book note, or one made by exporting), add each new highlight to it a moment after you make it. Nothing already in the note is ever changed or removed, so you can edit the note freely; a highlight you delete from the note isn't added back. PDFs without a note are left alone. Highlights are added by the device that runs background tasks, so they appear once your edits reach it. Exporting by hand works on any device.");
    new Setting(notes)
      .setName("Export annotations")
      .setDesc(`Choose annotated PDFs and export each one as a readable Markdown note in ${STORAGE_FOLDER}/exports/.`)
      .addButton(button => button.setButtonText("Choose PDFs to export").onClick(this.openExport));
    new Setting(headings.more(notes, "notes"))
      .setName("Legacy annotation folder")
      .setDesc("Look here for older Markdown annotation notes that target the open PDF.")
      .addText(text => text
        .setPlaceholder("PDF annotations")
        .setValue(host.settings.legacyAnnotationFolder)
        .onChange(value => void host.updateSetting("legacyAnnotationFolder", value.trim().replace(/^\/+|\/+$/g, "") || "PDF annotations")));

    const advanced = headings.add(containerEl, "advanced", "Advanced");
    this.toggle(advanced, "automaticPdfBackups", "Create automatic PDF recovery copies", "Copy each opened PDF into PDF Annotator's recovery storage in the background. Only the device that runs background tasks makes copies. Keep this off for the smoothest large-PDF and cloud-vault performance.");
  }

  private toggle(parent: HTMLElement, key: ToggleKey, name: string, desc: string, saved?: () => void): void {
    new Setting(parent).setName(name).setDesc(desc).addToggle(toggle => toggle
      .setValue(this.host.settings[key])
      .onChange(value => void this.host.updateSetting(key, value).then(saved)));
  }
}
