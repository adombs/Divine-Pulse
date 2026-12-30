/**
 * Settings (#/settings/<section>): a rail of sections on the left (each marked when it holds unsaved changes or a
 * field to fix), the picked section's settings on the right in groups of rows (what it is and what it does, then the
 * control), and a Save bar along the bottom of that panel while anything is unsaved. On desktop the page fits the
 * window and only the panel scrolls. Appearance and spoilers apply at once (they're kept in this browser); the
 * tracker's own settings wait for Save. Each section is its own file under settings/. Styles: settings.css.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import { FormEvent, KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { api, Settings } from "../api";
import { ToastState } from "./Toasts";
import { Segmented } from "./ui";
import { settingsSections, type SettingsTab } from "../settingsSections";
import { AppearanceState } from "../appearance";
import { useNav } from "../nav";
import { keepChoice, readKeptOne, storedRaw } from "../keptChoices";
import { IS_LINUX, IS_MAC, PLATFORM, type Platform } from "../platform";
import { ErrorBoundary } from "./ErrorBoundary";
import { PageHeader } from "./layout";
import { Icon, IconName } from "./Icon";
import { MemoryCheck } from "./MemoryCheck";
import { GameFilesSection } from "./game-files/GameFilesSection";
import { AppearanceSection } from "./settings/AppearanceSection";
import { BattleReplaySection } from "./settings/BattleReplaySection";
import { SpoilerSection } from "./settings/SpoilerSection";
import { EbstSection } from "./settings/EbstSection";
import { GameSavesSection } from "./settings/GameSavesSection";
import { StorageSection } from "./settings/StorageSection";
import { AboutSection } from "./settings/AboutSection";
import { Group, Row } from "./settings/SettingsRows";
import { CompanionDetails } from "./settings/CompanionSection";
import { isCompanion } from "../companion";
import "./settings-game-files.css";
import "./settings.css";

/** What each game reader needs, under Settings > General > Game. */
const READER_NOTES: Record<Settings["memory_reader"], string> = {
  auto: "Finds the game in whichever supported program is running: Eden (Windows or Linux, with fastmem enabled), Astris (macOS), Ryubing or Ryujinx, or FE3H Recomp by onerag90 (Windows). Fire Emblem: Three Houses must be v1.2.0.",
  eden: "Requires Windows or Linux, Eden with fastmem enabled, and Fire Emblem: Three Houses v1.2.0.",
  ryujinx: "Requires Astris on macOS, or Ryubing (or Ryujinx) on Windows, macOS or Linux, running Fire Emblem: Three Houses v1.2.0.",
  recomp: "Requires Windows, FE3H Recomp by onerag90 (fe3hrecomp.exe) running Fire Emblem: Three Houses v1.2.0.",
};

const READERS: [Settings["memory_reader"], string][] = [["auto", "Auto"], ["eden", "Eden"], ["ryujinx", "Astris / Ryubing"], ["recomp", "FE3H Recomp by onerag90"]];
/** Readers a computer can't use (Eden is read on Windows and Linux, and FE3H Recomp is a Windows program): left out
 * there, unless already chosen (settings brought over from another computer). */
const UNAVAILABLE_READERS: Record<Platform, Settings["memory_reader"][]> = { windows: [], macos: ["eden", "recomp"], linux: ["recomp"] };
/** Not yet tried with the real emulators and the game. */
const LINUX_NOTE = " Linux support is experimental: if the game isn't found, please report it with About > Copy problem report.";
/** Astris only runs on macOS. */
const readerName = (id: Settings["memory_reader"], name: string) => (id === "ryujinx" && IS_LINUX ? "Ryubing / Ryujinx" : name);

/** The Settings section last viewed, opened when the link names none. */
const SETTINGS_TAB_KEY = "divine-pulse-settings-tab";
const SECTION_ICON: Record<SettingsTab, IconName> = {
  general: CONCEPT_ICON.settings, saves: CONCEPT_ICON.archive, "game-files": CONCEPT_ICON.item, storage: CONCEPT_ICON.storage,
  ebst: CONCEPT_ICON.statUp, spoilers: CONCEPT_ICON.hide, "battle-replay": CONCEPT_ICON.play, appearance: CONCEPT_ICON.edit,
  about: CONCEPT_ICON.info,
};
const TABS = settingsSections().map((s) => ({ ...s, icon: SECTION_ICON[s.id] }));


interface SettingsProps {
  toasts: ToastState;
  onSaved: (s: Settings) => void;
  appearance: AppearanceState;
}

export function SettingsPage({ toasts, onSaved, appearance }: SettingsProps) {
  const nav = useNav();
  // A link to a section opens it; otherwise the section last viewed (General the first time).
  const tab = TABS.find((t) => t.id === nav.route.tab)?.id
    ?? readKeptOne<SettingsTab>(storedRaw(SETTINGS_TAB_KEY), TABS.map((t) => t.id), TABS[0].id);
  useEffect(() => keepChoice(SETTINGS_TAB_KEY, tab), [tab]);
  // The address names the section that opened, so Back from the next one returns to it.
  useEffect(() => { if (nav.route.tab !== tab) nav.go({ page: "settings", tab }, { replace: true }); }, [nav, tab]);
  const setTab = (t: SettingsTab) => nav.go({ page: "settings", tab: t });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [recordingLimit, setRecordingLimit] = useState("3");
  const [windowMode, setWindowMode] = useState<Settings["window_mode"]>("windowed");
  const [memoryReader, setMemoryReader] = useState<Settings["memory_reader"]>("auto");
  const [duplicates, setDuplicates] = useState<Settings["duplicate_battles"]>("keep_best");
  const [checkUpdates, setCheckUpdates] = useState(true);
  const [launchWithGame, setLaunchWithGame] = useState(false);
  const [companion, setCompanion] = useState(false);
  const [backupLimit, setBackupLimit] = useState("3");
  const [saveFolder, setSaveFolder] = useState("");
  // The window mode only applies to the desktop window, not the browser.
  const [desktop, setDesktop] = useState(false);
  const ids = useId();
  const railRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  const apply = (s: Settings) => {
    setSettings(s);
    setWindowMode(s.window_mode);
    setMemoryReader(s.memory_reader);
    setDuplicates(s.duplicate_battles ?? "keep_best");
    setCheckUpdates(s.check_updates ?? true);
    setLaunchWithGame(s.launch_with_game ?? false);
    setCompanion(s.companion ?? false);
    setRecordingLimit(String(s.max_recordings));
    setBackupLimit(String(s.save_backups ?? 3));
    setSaveFolder(s.save_folder ?? "");
  };

  // A failed read used to leave the page on "Loading…" for good, with an unhandled rejection.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoadError(null);
    api.settings().then((s) => { if (live) apply(s); }, (err: Error) => { if (live) setLoadError(err.message); });
    if (!isCompanion()) api.about().then((a) => { if (live) setDesktop(a.desktop); }, () => { if (live) setDesktop(false); });
    return () => { live = false; };
  }, [loadAttempt]);
  // A new section starts at its top.
  useEffect(() => { panelRef.current?.scrollTo({ top: 0 }); }, [tab]);

  const count = Number(recordingLimit);
  const invalid = !recordingLimit.trim() || !Number.isInteger(count) || count < 0 || count > 1000;
  const backups = Number(backupLimit);
  const backupsInvalid = !backupLimit.trim() || !Number.isInteger(backups) || backups < 0 || backups > 100;
  const problems: Partial<Record<SettingsTab, boolean>> = { general: invalid, saves: backupsInvalid };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (invalid || backupsInvalid) return;
    try {
      const s = await api.saveSettings({
        window_mode: windowMode,
        memory_reader: memoryReader,
        duplicate_battles: duplicates,
        check_updates: checkUpdates,
        launch_with_game: launchWithGame,
        ...(isCompanion() ? {} : { companion }),
        max_recordings: count,
        save_backups: backups,
        save_folder: saveFolder.trim(),
      });
      apply(s);
      onSaved(s);
      toasts.push({ kind: "ok", title: "Settings saved" });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't save settings", body: (err as Error).message });
    }
  };

  if (!settings) {
    return (
      <section className="settings-page">
        <PageHeader title="Settings" />
        {loadError
          ? <p className="notice" role="alert">Couldn't read the settings: {loadError} <button type="button" className="btn small" onClick={() => setLoadAttempt((n) => n + 1)}>Try again</button></p>
          : <p className="muted">Loading…</p>}
      </section>
    );
  }

  const changed: Partial<Record<SettingsTab, boolean>> = {
    general: count !== settings.max_recordings || windowMode !== settings.window_mode || memoryReader !== settings.memory_reader || duplicates !== (settings.duplicate_battles ?? "keep_best") || checkUpdates !== (settings.check_updates ?? true)
      || launchWithGame !== (settings.launch_with_game ?? false) || companion !== (settings.companion ?? false),
    saves: backups !== (settings.save_backups ?? 3) || saveFolder.trim() !== (settings.save_folder ?? ""),
  };
  const dirty = Object.values(changed).some(Boolean);

  const tabNames = (which: Partial<Record<SettingsTab, boolean>>) =>
    TABS.filter((t) => which[t.id]).map((t, i, all) => (
      <span key={t.id}>
        {i > 0 && (i === all.length - 1 ? " and " : ", ")}
        <button type="button" className="link-btn" onClick={() => setTab(t.id)}>
          {t.label}
        </button>
      </span>
    ));
  const railKey = (e: KeyboardEvent, i: number) => {
    const n = TABS.length;
    const to = e.key === "ArrowDown" || e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(TABS[to].id);
    railRefs.current[to]?.focus();
  };
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <section className="settings-page">
      <PageHeader
        title="Settings"
      />
      {isCompanion() && <p className="muted">For this device only. The rest of Divine Pulse's settings are on the PC.</p>}
      <div className="settings-shell">
        <nav className="settings-rail" aria-label="Settings sections">
          <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" className="rail-list">
            {TABS.map((t, i) => {
              const mark = problems[t.id] ? "error" : changed[t.id] ? "changed" : null;
              return (
                <button
                  key={t.id}
                  ref={(el) => { railRefs.current[i] = el; }}
                  type="button"
                  role="tab"
                  id={`${ids}-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`${ids}-panel`}
                  tabIndex={tab === t.id ? 0 : -1}
                  className={`rail-tab${tab === t.id ? " on" : ""}`}
                  onClick={() => setTab(t.id)}
                  onKeyDown={(e) => railKey(e, i)}
                >
                  <span className="rail-icon" aria-hidden="true"><Icon name={t.icon} /></span>
                  <span className="rail-text">
                    <span className="rail-label">{t.label}</span>
                    <span className="rail-blurb">{t.blurb}</span>
                  </span>
                  {mark && (
                    <span className={`rail-mark ${mark}`} title={mark === "error" ? "A field here needs fixing" : "Unsaved changes"}>
                      <span className="set-sr">{mark === "error" ? ", needs fixing" : ", unsaved changes"}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
        <form className="settings-panel" onSubmit={save} noValidate>
          <div className="settings-scroll" ref={panelRef} id={`${ids}-panel`} role="tabpanel" aria-labelledby={`${ids}-tab-${tab}`}>
            <header className="settings-panel-head">
              <h2>{current.label}</h2>
              <p>{current.blurb}</p>
            </header>
            <div key={tab} className="settings-body">
              <ErrorBoundary scope="section" name={current.label}>
              {tab === "game-files" && <GameFilesSection desktop={desktop} heading={false} />}
              {tab === "general" && (
                <>
                  <Group title="Game" note={READER_NOTES[memoryReader] + (IS_LINUX ? LINUX_NOTE : "")}>
                    <Row label="Read the game from" hint="Save the setting, then check the connection.">
                      <Segmented label="Read the game from" value={memoryReader} onChange={setMemoryReader} options={READERS.filter(([id]) => !UNAVAILABLE_READERS[PLATFORM].includes(id) || id === settings.memory_reader).map(([id, name]) => [id, readerName(id, name)])} />
                    </Row>
                    <Row label="Connection">
                      <MemoryCheck key={settings.memory_reader} />
                    </Row>
                    {PLATFORM === "windows" && (
                      <Row label="Launch with Game" hint="Opens Divine Pulse when Eden, Ryubing/Ryujinx or FE3H Recomp starts, even after you close it.">
                        <Segmented label="Launch with Game" value={launchWithGame ? "on" : "off"} onChange={(v) => setLaunchWithGame(v === "on")} options={[["on", "On"], ["off", "Off"]]} />
                      </Row>
                    )}
                  </Group>
                  <Group title="Battle recordings">
                    <Row label="Maximum raw recordings" htmlFor={ids + "-recordings"}
                      hint="0 turns it off. The oldest are removed first."
                      error={invalid ? "Enter a whole number from 0 to 1000." : undefined}>
                      <input id={ids + "-recordings"} type="number" min={0} max={1000} step={1}
                        value={recordingLimit} onChange={(e) => setRecordingLimit(e.target.value)} aria-invalid={invalid} />
                    </Row>
                  </Group>
                  <Group title="Battles">
                    <Row label="Repeated battles">
                      <Segmented label="Repeated battles" value={duplicates} onChange={setDuplicates} options={[["keep_best", "Keep Best"], ["keep_latest", "Keep Latest"], ["ask", "Ask"]]} />
                    </Row>
                  </Group>
                  {!isCompanion() && (
                    <Group title="Phone companion">
                      <Row label="Use on a phone or tablet" hint="Shows your runs and battles on a phone on the same Wi-Fi, beside the game. Off until you turn it on; it starts listening on your network after a restart. Traffic on your network isn't encrypted.">
                        <Segmented label="Use on a phone or tablet" value={companion ? "on" : "off"} onChange={(v) => setCompanion(v === "on")} options={[["on", "On"], ["off", "Off"]]} />
                      </Row>
                      <CompanionDetails saved={settings.companion ?? false} />
                    </Group>
                  )}
                  <Group title="Updates">
                    <Row label="Check for updates on startup">
                      <Segmented label="Check for updates on startup" value={checkUpdates ? "on" : "off"} onChange={(v) => setCheckUpdates(v === "on")} options={[["on", "On"], ["off", "Off"]]} />
                    </Row>
                  </Group>
                  {desktop && (
                    <Group title="Window">
                      <Row label="Mode">
                        <Segmented label="Window mode" value={windowMode} onChange={setWindowMode} options={[["windowed", "Windowed"], ["fullscreen", IS_MAC ? "Full Screen" : "Borderless Fullscreen"]]} />
                      </Row>
                    </Group>
                  )}
                </>
              )}
              {tab === "saves" && (
                <GameSavesSection key={`${settings.save_folder ?? ""}|${settings.save_backups}`} toasts={toasts} id={ids + "-backups"}
                  limit={backupLimit} setLimit={setBackupLimit} invalid={backupsInvalid}
                  folder={saveFolder} setFolder={setSaveFolder} />
              )}
              {tab === "spoilers" && <SpoilerSection toasts={toasts} />}
              {tab === "ebst" && <EbstSection key={settings.active_run_id} runId={settings.active_run_id} toasts={toasts} />}
              {tab === "appearance" && <AppearanceSection state={appearance} />}
              {tab === "battle-replay" && <BattleReplaySection state={appearance} />}
              {tab === "storage" && <StorageSection toasts={toasts} onSaves={() => setTab("saves")} />}
              {tab === "about" && <AboutSection toasts={toasts} />}
              </ErrorBoundary>
            </div>
          </div>
          {dirty && (
            <div className={`settings-save${invalid || backupsInvalid ? " invalid" : ""}`} role="status">
              <span className="settings-save-text">
                {invalid || backupsInvalid ? <>Fix the fields marked in red on {tabNames(problems)} to save</> : <>Unsaved changes on {tabNames(changed)}</>}
              </span>
              <button className="btn primary" type="submit" disabled={invalid || backupsInvalid}>
                Save Settings
              </button>
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
