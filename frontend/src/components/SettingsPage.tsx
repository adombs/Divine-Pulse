/**
 * Settings (#/settings/<section>): a rail of sections on the left (each marked when it holds unsaved changes or a
 * field to fix), the picked section's settings on the right in groups of rows (what it is and what it does, then the
 * control), and a Save bar along the bottom of that panel while anything is unsaved. On desktop the page fits the
 * window and only the panel scrolls. Appearance and spoilers apply at once (they're kept in this browser); the
 * tracker's own settings wait for Save. Styles: settings.css.
 */
import { CONCEPT_ICON } from "../icons/concepts";
import { FormEvent, KeyboardEvent, ReactNode, useEffect, useId, useRef, useState } from "react";
import { About, api, LABELS, SaveBackupStatus, SaveFolderBackups, SaveSnapshot, Settings, type BackupFile, type StorageReport } from "../api";
import { fileSize, plural } from "../format";
import { eraseAllDeletedQuestion } from "../storageActions";
import { DEFAULT_CONFIG, EBST_TYPES, EbstConfig, EbstType, multiplierOf, MultiplierKey, OTHER_KEYS } from "../ebst";
import { SPOILER_CATEGORIES, SpoilerCategory, setAllSpoilers, setSpoilers, useSpoilers } from "../spoilers";
import { ToastState } from "./Toasts";
import { Segmented, Switch } from "./ui";
import { SETTINGS_SECTIONS, type SettingsTab } from "../settingsSections";
import { AppearanceState, FONTS, TEXT_SCALE, loadFont } from "../appearance";
import { useNav } from "../nav";
import { keepChoice, readKeptOne, storedRaw } from "../keptChoices";
import { IS_LINUX, IS_MAC, PLATFORM, PLATFORM_NAME, type Platform } from "../platform";
import { PageHeader } from "./layout";
import { Icon, IconName } from "./Icon";
import { MemoryCheck } from "./MemoryCheck";
import { Modal } from "./Modal";
import { StaggerSlider } from "./battle/replay";
import { PanSensitivitySlider, PanSpeedSlider } from "./battle/camera";
import { BattleReplaySettings } from "./battle/OverlaySettings";
import { FACE_LOOKS, UNIT_LOOKS } from "./battle/mapIcons";
import { StepSlider } from "./Slider";
import { GameFilesSection } from "./game-files/GameFilesSection";
import { useReference } from "../reference/types";
import { Sources, SpoilerButton } from "./common";
import "./settings-game-files.css";
import "./settings.css";

const TEXT_STOPS = Math.round((TEXT_SCALE.max - TEXT_SCALE.min) / TEXT_SCALE.step) + 1;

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
/** Whose game saves are found without being asked for. */
const SAVES_FOUND = IS_LINUX ? "Eden's and Ryubing's" : "Eden's, Astris's and Ryubing's";
/** Astris only runs on macOS. */
const readerName = (id: Settings["memory_reader"], name: string) => (id === "ryujinx" && IS_LINUX ? "Ryubing / Ryujinx" : name);

/** The Settings section last viewed, opened when the link names none. */
const SETTINGS_TAB_KEY = "divine-pulse-settings-tab";
const SECTION_ICON: Record<SettingsTab, IconName> = {
  general: CONCEPT_ICON.settings, saves: CONCEPT_ICON.archive, "game-files": CONCEPT_ICON.item, storage: CONCEPT_ICON.archive,
  ebst: CONCEPT_ICON.statUp, spoilers: CONCEPT_ICON.hide, "battle-replay": CONCEPT_ICON.play, appearance: CONCEPT_ICON.edit,
  about: CONCEPT_ICON.info,
};
const TABS = SETTINGS_SECTIONS.map((s) => ({ ...s, icon: SECTION_ICON[s.id] }));

/** A group of settings under a small title, in one framed panel. */
function Group({ title, right, note, children }: { title: string; right?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-group" aria-label={title}>
      <header className="set-group-head">
        <h3>{title}</h3>
        {right && <div className="set-group-right">{right}</div>}
      </header>
      {note && <p className="set-group-note">{note}</p>}
      <div className="set-rows">{children}</div>
    </section>
  );
}

/**
 * One setting: its name and what it does on the left, the control on the right (below, when `wide`). `htmlFor` ties
 * the name to an input.
 */
function Row({ label, hint, htmlFor, error, wide, children }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`set-row${wide ? " wide" : ""}${error ? " invalid" : ""}`}>
      <div className="set-text">
        {htmlFor ? <label className="set-label" htmlFor={htmlFor}>{label}</label> : <span className="set-label">{label}</span>}
        {hint && <span className="set-hint">{hint}</span>}
        {error && <span className="set-error" role="alert">{error}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function AppearanceSection({ state }: { state: AppearanceState }) {
  const { appearance, update } = state;
  // Load every font so the previews below render in their own typeface.
  useEffect(() => FONTS.forEach(loadFont), []);
  // The text size waits for Apply: resizing everything while the slider is dragged makes the page jump.
  const [textScale, setTextScale] = useState(appearance.textScale);
  useEffect(() => setTextScale(appearance.textScale), [appearance.textScale]);
  return (
    <>
      <Group title="Text">
        <Row label="Text size">
          <StepSlider
            label="Text size"
            bare
            stops={TEXT_STOPS}
            value={Math.round((textScale - TEXT_SCALE.min) / TEXT_SCALE.step)}
            onChange={(i) => setTextScale(Math.round((TEXT_SCALE.min + i * TEXT_SCALE.step) * 100) / 100)}
            valueText={`${Math.round(textScale * 100)}%`}
            variant="timeline"
            slim
            after={
              <>
                <span className="text-size-value">{Math.round(textScale * 100)}%</span>
                <button type="button" className="btn small" disabled={textScale === appearance.textScale} onClick={() => update({ textScale })}>
                  Apply
                </button>
                {appearance.textScale !== 1 && (
                  <button type="button" className="link-btn" onClick={() => update({ textScale: 1 })}>
                    Reset
                  </button>
                )}
              </>
            }
          />
        </Row>
        <Row label="Font" wide>
          <div className="font-grid" role="radiogroup" aria-label="Font">
            {FONTS.map((f) => (
              <button
                type="button"
                role="radio"
                aria-checked={appearance.font === f.id}
                key={f.id}
                className={`font-option item ${appearance.font === f.id ? "selected" : ""}`}
                onClick={() => update({ font: f.id })}
              >
                <span className="font-name" style={{ fontFamily: f.heading }}>
                  {f.label}
                </span>
                <span className="font-sample" style={{ fontFamily: f.text }}>
                  Lysithea von Ordelia
                </span>
                <span className="font-nums" style={{ fontFamily: f.nums }}>
                  Str 17 · Mag 23 · eBST 19.5
                </span>
                <span className="font-desc">{f.description}</span>
              </button>
            ))}
          </div>
        </Row>
      </Group>
      <Group title="Colours">
        <Row
          label="Colour-blind friendly"
          hint="Blue and orange in place of green and red: better and worse, kept and broken, ally and enemy units. Pictures and videos you export use it too."
        >
          <Switch checked={appearance.colourBlind} label="Colour-blind friendly colours" onChange={(colourBlind) => update({ colourBlind })} />
        </Row>
      </Group>
      <Group title="Start">
        <Row label="On start" hint="Where I left off loads the run you had open and reopens its page after a restart. If that run is gone, Home opens.">
          <Segmented
            label="On start"
            value={appearance.onStart}
            onChange={(onStart) => update({ onStart })}
            options={[
              ["home", "Home", "Open on Home and choose a run to load"],
              ["resume", "Where I left off", "Load the last run and reopen its page"],
            ]}
          />
        </Row>
      </Group>
    </>
  );
}

/** Settings > Battle Replay: how units look in battle and on the map, how a replay plays, then the map's overlays. */
function BattleReplaySection({ state }: { state: AppearanceState }) {
  const { appearance, update } = state;
  const { preferences, setSpoiler } = useSpoilers();
  return (
    <>
      <Group title="Portraits and faces" note="When a sprite is unavailable, its portrait is used instead.">
        <Row
          label="Portraits"
          hint={
            <>
              Auto matches the run's chapter.
              {!preferences.portraits && <> Part II needs its spoiler shown.</>}
            </>
          }
        >
          <Segmented
            label="Portraits"
            value={appearance.portraits}
            onChange={(portraits) => { if (portraits === "part2") setSpoiler("portraits", true); update({ portraits }); }}
            options={[["auto", "Auto"], ["part1", "Part I"], ["part2", "Part II"]]}
          />
        </Row>
        <Row label="My unit faces" hint="In battle: unit lists, the log and cards.">
          <Segmented label="My unit faces in battle" value={appearance.myUnitFaces} onChange={(myUnitFaces) => update({ myUnitFaces })} options={FACE_LOOKS} />
        </Row>
        <Row label="Other unit faces" hint="In battle: Enemy Units, Ally Units and Third Army.">
          <Segmented label="Other unit faces in battle" value={appearance.otherUnitFaces} onChange={(otherUnitFaces) => update({ otherUnitFaces })} options={FACE_LOOKS} />
        </Row>
      </Group>
      <Group title="Battle map">
        <Row label="My units">
          <Segmented label="My units on the battle map" value={appearance.mapMine} onChange={(mapMine) => update({ mapMine })} options={UNIT_LOOKS} />
        </Row>
        <Row label="Other units">
          <Segmented label="Other units on the battle map" value={appearance.mapOthers} onChange={(mapOthers) => update({ mapOthers })} options={UNIT_LOOKS} />
        </Row>
        <Row label="Group actions" hint="Actions in a row on the same unit replay together.">
          <Switch checked={appearance.groupActions} label="Replay grouped actions together" onChange={(groupActions) => update({ groupActions })} />
        </Row>
        {appearance.groupActions && (
          <>
            <Row label="Stagger grouped actions" hint="Play grouped actions one after another.">
              <Switch checked={appearance.staggerActions} label="Stagger grouped actions" onChange={(staggerActions) => update({ staggerActions })} />
            </Row>
            {appearance.staggerActions && (
              <Row label="Stagger" hint="0%: all at once. 100%: one after another.">
                <StaggerSlider value={appearance.actionStagger} onChange={(actionStagger) => update({ actionStagger })} />
              </Row>
            )}
          </>
        )}
        <Row label="Camera pan speed" hint="How fast the camera moves to the next action.">
          <PanSpeedSlider value={appearance.panSpeed} onChange={(panSpeed) => update({ panSpeed })} />
        </Row>
        <Row label="Camera pan sensitivity" hint="How close to the edge before the camera pans.">
          <PanSensitivitySlider value={appearance.panMargin} onChange={(panMargin) => update({ panMargin })} />
        </Row>
      </Group>
      <p className="set-group-note">For the battle page. Export Video has its own.</p>
      <BattleReplaySettings />
    </>
  );
}

function SpoilerSection({ toasts }: { toasts: ToastState }) {
  const { preferences, setSpoiler } = useSpoilers();
  const categories = Object.keys(SPOILER_CATEGORIES) as SpoilerCategory[];
  const shown = categories.filter((c) => preferences[c]).length;
  // Show all and Hide all overwrite each category's choice; Undo puts those choices back. A click that changes nothing shows no toast.
  const setAll = (show: boolean) => {
    const previous = setAllSpoilers(show);
    const changed = categories.filter((c) => previous[c] !== show).length;
    if (!changed) return;
    toasts.push({
      kind: "ok",
      title: `${show ? "Showed" : "Hid"} ${changed} spoiler categor${changed === 1 ? "y" : "ies"}`,
      ttl: 9000,
      action: { label: "Undo", run: () => { setSpoilers(previous); } },
    });
  };
  return (
    <Group
      title={`${shown} of ${categories.length} shown`}
      
      right={
        <div className="settings-actions">
          <SpoilerButton onClick={() => setAll(true)} label="Show all spoilers" />
          <SpoilerButton conceal onClick={() => setAll(false)} label="Hide all spoilers" />
        </div>
      }
    >
      {categories.map((category) => (
        <Row
          key={category}
          label={SPOILER_CATEGORIES[category].label}
          hint={<span aria-live="polite"><strong className={`spoiler-state${preferences[category] ? " shown" : ""}`}>{preferences[category] ? "Shown" : "Hidden"}:</strong> {SPOILER_CATEGORIES[category].hint}</span>}
        >
          <SpoilerButton conceal={preferences[category]} onClick={() => setSpoiler(category, !preferences[category])} label={`${preferences[category] ? "Hide" : "Show"} ${SPOILER_CATEGORIES[category].label.toLowerCase()}`} />
        </Row>
      ))}
    </Group>
  );
}

/** A multiplier of 0 or more; what's typed is kept until the box is left, and only a usable number is taken. */
function MultiplierInput({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="ebst-multiplier">
      <span aria-hidden>×</span>
      <input
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const typed = e.target.valueAsNumber;
          if (Number.isFinite(typed) && typed >= 0) onChange(typed);
        }}
        onBlur={() => setDraft(null)}
      />
    </span>
  );
}

/** The offense and defense stats, which only follow their type: whether `physical` or `magical` can be counted. */
const countsUnder = (type: EbstType, own: "physical" | "magical") => type === "auto" || type === "flex" || type === own;

function EbstSection({ runId, toasts }: { runId: string | null; toasts: ToastState }) {
  const [config, setConfig] = useState<EbstConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!runId) return;
    let live = true;
    setLoading(true);
    api.runEbst(runId).then(
      (value) => { if (live) { setConfig(value); setError(""); setLoading(false); } },
      (err: Error) => { if (live) { setError(err.message); setLoading(false); } },
    );
    return () => { live = false; };
  }, [runId]);
  if (!runId) return <p className="set-empty">Create a playthrough to set eBST for its units.</p>;
  if (loading) return <p className="set-empty">Loading eBST settings…</p>;
  if (error) return <p className="set-empty field-hint error">{error}</p>;
  const apply = async () => {
    setSaving(true);
    try {
      const { config: saved, previous } = await api.setRunEbst(runId, config);
      setConfig(saved);
      toasts.push({
        kind: "ok",
        title: "eBST applied to all units",
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            api.restoreRunEbst(runId, previous)
              .then(setConfig)
              .catch((e) => toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message }));
          },
        },
      });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't apply eBST", body: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };
  const multiplier = (key: MultiplierKey, label: string) => (
    <MultiplierInput
      label={label}
      value={multiplierOf(config, key)}
      onChange={(value) => setConfig((old) => ({ ...old, multipliers: { ...old.multipliers, [key]: value } }))}
    />
  );
  return (
    <>
      <Group
        title="eBST for this playthrough"
        note="Apply sets every unit's eBST, and the default for new units."
      >
        {(["offense", "defense"] as const).map((field) => (
          <Row key={field} label={field === "offense" ? "Offense type" : "Defense type"}>
            <Segmented
              label={`eBST ${field} type`}
              value={config[field]}
              onChange={(value) => setConfig((old) => ({ ...old, [field]: value }))}
              options={EBST_TYPES.map(({ id, label, hint }) => [id, label, hint] as const)}
            />
          </Row>
        ))}
      </Group>
      <Group title="Stats and multipliers" note="Str, Mag, Def and Res follow the types above. Under Flex, only the Flex multiplier counts.">
        {([
          ["str", config.offense, "physical"],
          ["mag", config.offense, "magical"],
          ["def", config.defense, "physical"],
          ["res", config.defense, "magical"],
        ] as const).map(([key, type, own]) => (
          <Row key={key} label={LABELS[key]}>
            <span className="ebst-stat">
              <Switch checked={countsUnder(type, own)} disabled onChange={() => {}} label={`${LABELS[key]} in eBST, set by the type`} />
              {multiplier(key, `${LABELS[key]} multiplier`)}
            </span>
          </Row>
        ))}
        {OTHER_KEYS.map((key) => (
          <Row key={key} label={LABELS[key]}>
            <span className="ebst-stat">
              <Switch
                checked={config.stats.includes(key)}
                label={`Include ${LABELS[key]} in eBST`}
                onChange={(on) => setConfig((old) => ({ ...old, stats: OTHER_KEYS.filter((k) => k === key ? on : old.stats.includes(k)) }))}
              />
              {multiplier(key, `${LABELS[key]} multiplier`)}
            </span>
          </Row>
        ))}
        <Row label="Offense Flex">{multiplier("off_flex", "Offense Flex multiplier")}</Row>
        <Row label="Defense Flex">{multiplier("def_flex", "Defense Flex multiplier")}</Row>
      </Group>
      <div className="set-apply">
        <button type="button" className="btn primary" disabled={saving} onClick={apply}>{saving ? "Applying…" : "Apply to all units"}</button>
      </div>
    </>
  );
}

interface SettingsProps {
  toasts: ToastState;
  onSaved: (s: Settings) => void;
  appearance: AppearanceState;
}

export function SettingsPage({ toasts, onSaved, appearance }: SettingsProps) {
  const nav = useNav();
  // A link to a section opens it; otherwise the section last viewed (General the first time).
  const tab = TABS.find((t) => t.id === nav.route.tab)?.id
    ?? readKeptOne<SettingsTab>(storedRaw(SETTINGS_TAB_KEY), TABS.map((t) => t.id), "general");
  useEffect(() => keepChoice(SETTINGS_TAB_KEY, tab), [tab]);
  const setTab = (t: SettingsTab) => nav.go({ page: "settings", tab: t });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [recordingLimit, setRecordingLimit] = useState("3");
  const [windowMode, setWindowMode] = useState<Settings["window_mode"]>("windowed");
  const [memoryReader, setMemoryReader] = useState<Settings["memory_reader"]>("auto");
  const [duplicates, setDuplicates] = useState<Settings["duplicate_battles"]>("keep_best");
  const [checkUpdates, setCheckUpdates] = useState(true);
  const [launchWithGame, setLaunchWithGame] = useState(false);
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
    api.about().then((a) => { if (live) setDesktop(a.desktop); }, () => { if (live) setDesktop(false); });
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
    return loadError
      ? <div className="startup-error" role="alert"><span>Couldn't read the settings: {loadError}</span><button type="button" className="btn" onClick={() => setLoadAttempt((n) => n + 1)}>Retry</button></div>
      : <p className="muted">Loading…</p>;
  }

  const changed: Partial<Record<SettingsTab, boolean>> = {
    general: count !== settings.max_recordings || windowMode !== settings.window_mode || memoryReader !== settings.memory_reader || duplicates !== (settings.duplicate_battles ?? "keep_best") || checkUpdates !== (settings.check_updates ?? true)
      || launchWithGame !== (settings.launch_with_game ?? false),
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

/** A save file's name as the game's menus would say it: "slot00" is Slot 1, "suspend" the suspend save. FE3H Recomp
 * keeps each profile's saves in a folder of their own ("save_0/slot00"). */
function saveName(file: string): string {
  const [folder, name] = file.includes("/") ? [file.slice(0, file.lastIndexOf("/")), file.slice(file.lastIndexOf("/") + 1)] : ["", file];
  const slot = /^slot(\d+)$/i.exec(name);
  const label = slot ? `Slot ${Number(slot[1]) + 1}` : SAVE_NAMES[name.toLowerCase()] ?? name;
  return folder ? `${folder}: ${label}` : label;
}
const SAVE_NAMES: Record<string, string> = { auto: "Autosave", suspend: "Suspend", system: "System" };
const KIND_LABEL: Record<SaveSnapshot["kind"], string> = { auto: "Automatic", manual: "Manual", restore: "Before restore" };
/** Rows shown before "Show older". */
const SNAPSHOTS_SHOWN = 8;

function listNames(files: string[], most = 4): string {
  const names = files.map(saveName);
  return names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`;
}

function snapshotTime(time: string, seconds = false): string {
  const when = new Date(time);
  return Number.isNaN(when.getTime()) ? time : when.toLocaleString(undefined, {
    weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}),
  });
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
/** "2 minutes ago", "yesterday". */
function timeAgo(time: string, now = Date.now()): string {
  const seconds = (new Date(time).getTime() - now) / 1000;
  if (Number.isNaN(seconds)) return "";
  if (Math.abs(seconds) < 45) return "just now";
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2629800], ["year", 31557600]];
  let unit = steps[0];
  for (const step of steps) if (Math.abs(seconds) >= step[1]) unit = step;
  return RELATIVE.format(Math.round(seconds / unit[1]), unit[0]);
}

/** What a snapshot holds, against the one before it: changed saves, and slots that are new or gone. */
function snapshotSummary(s: SaveSnapshot): string {
  if (s.changed === null) return `${s.files.length} save files`;
  if (s.changed.length === 0) return "No saves changed since the snapshot before";
  const added = new Set(s.added ?? []);
  const removed = new Set(s.removed ?? []);
  const changed = s.changed.filter((f) => !added.has(f) && !removed.has(f));
  return [
    changed.length ? `Changed: ${listNames(changed)}` : "",
    added.size ? `New: ${listNames([...added])}` : "",
    removed.size ? `Gone: ${listNames([...removed])}` : "",
  ].filter(Boolean).join(" · ");
}

/** Snapshots taken within the same minute need their seconds to be told apart. */
function sameMinute(a: string, b: string): boolean {
  return a.slice(0, 16) === b.slice(0, 16);
}

/** Game Saves: snapshots of the whole save folder (every slot, the autosave, the suspend save and the system file
 * together), taken when the game saves or with Back Up Now, and restored together. */
function GameSavesSection({ toasts, id, limit, setLimit, invalid, folder, setFolder }: {
  toasts: ToastState;
  id: string;
  limit: string;
  setLimit: (v: string) => void;
  invalid: boolean;
  folder: string;
  setFolder: (v: string) => void;
}) {
  const [status, setStatus] = useState<SaveBackupStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<{ save: SaveFolderBackups; snapshot: SaveSnapshot } | null>(null);
  // After a restore: when the restored saves are from, and the "Before restore" snapshot kept of the saves it replaced (Undo restore puts that back).
  const [restored, setRestored] = useState<{ save: string; time: string; kept: SaveSnapshot | null; undone?: boolean } | null>(null);
  const [deleting, setDeleting] = useState<{ save: SaveFolderBackups; snapshot: SaveSnapshot } | null>(null);
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const refresh = () => api.saveBackups().then(setStatus, () => setStatus(null));
  // New snapshots appear as the game saves, and the game opening or closing changes whether a restore can run.
  useEffect(() => {
    let live = true;
    const load = () => api.saveBackups().then((s) => { if (live) setStatus(s); }, () => { if (live) setStatus(null); });
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  const open = async () => {
    try {
      await api.openSaveBackups();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't open the folder", body: (e as Error).message });
    }
  };
  const backUpNow = async (save: SaveFolderBackups) => {
    setBusy(save.id);
    try {
      await api.takeSaveSnapshot(save.id);
      toasts.push({ kind: "ok", title: "Saves backed up", body: "This snapshot stays until you delete it." });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't back up the saves", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const restore = async () => {
    if (!restoring) return;
    setBusy(restoring.snapshot.id);
    try {
      const done = await api.restoreSaveSnapshot(restoring.save.id, restoring.snapshot.id);
      setRestored({ save: restoring.save.id, time: done.restored.time, kept: done.kept });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't restore the saves", body: (e as Error).message });
      await refresh();
    } finally {
      setBusy(null);
    }
  };
  // Puts back the saves the restore replaced, from its "Before restore" snapshot, through the same restore call.
  const undoRestore = async () => {
    if (!restored?.kept || restored.undone) return;
    const kept = restored.kept;
    setBusy(kept.id);
    try {
      await api.restoreSaveSnapshot(restored.save, kept.id);
      setRestored({ ...restored, undone: true });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't undo the restore", body: (e as Error).message });
      await refresh();
    } finally {
      setBusy(null);
    }
  };
  const closeRestore = () => {
    if (busy) return;
    setRestoring(null);
    setRestored(null);
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(deleting.snapshot.id);
    try {
      const { save, snapshot } = deleting;
      await api.deleteSaveSnapshot(save.id, snapshot.id);
      setDeleting(null);
      // The snapshot is set aside, not erased, while Undo is offered (the backend keeps it a little longer).
      toasts.push({
        kind: "info",
        title: "Snapshot deleted",
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            api.undeleteSaveSnapshot(save.id, snapshot.id)
              .then(() => refresh())
              .catch((e) => toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message }));
          },
        },
      });
      await refresh();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't delete the snapshot", body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const found = status?.sources ?? [];
  const gameOpen = status?.game_running ?? false;
  const now = Date.now();
  // What a restore would remove: save files there now that the snapshot doesn't have.
  const removedByRestore = restoring ? restoring.save.current.files.filter((f) => !restoring.snapshot.files.includes(f)) : [];
  return (
    <>
      {status?.saves.map((save) => {
        const shown = showAll[save.id] ? save.snapshots : save.snapshots.slice(0, SNAPSHOTS_SHOWN);
        const hidden = save.snapshots.length - shown.length;
        // Several snapshots can hold the saves as they are now: the newest of them says so.
        const nowId = save.snapshots.find((s) => s.current)?.id;
        return (
          <Group
            key={save.id}
            title={status.saves.length > 1 ? `Snapshots: ${save.id}` : "Snapshots"}
            right={(
              <button type="button" className="btn small" disabled={!save.found || busy !== null} onClick={() => void backUpNow(save)}>
                {busy === save.id ? "Backing up…" : "Back Up Now"}
              </button>
            )}
            note={<>
              A snapshot holds all your saves at one moment: every slot, the autosave, the suspend save and the system file. Restoring one puts
              them all back together, with the game closed.
              {status.saves.length > 1 && <> From <code className="path">{save.path}</code>.</>}
              {!save.found && " The save folder isn't there now: restoring a snapshot makes it again."}
            </>}
          >
            {gameOpen && (
              <div className="snap-warning" role="status">
                <Icon name={CONCEPT_ICON.warning} /> The game is open. Close it to restore a snapshot: it keeps your saves in memory and would write over them.
              </div>
            )}
            {save.snapshots.length === 0 ? (
              <div className="set-row wide"><span className="set-hint">No snapshots yet. One is taken the next time the game saves, or press Back Up Now.</span></div>
            ) : (
              <ul className="snap-list">
                {shown.map((snap, i) => {
                  const neighbours = [save.snapshots[i - 1], save.snapshots[i + 1]].filter(Boolean);
                  const time = snapshotTime(snap.time, neighbours.some((n) => sameMinute(n.time, snap.time)));
                  return (
                    <li key={snap.id} className={`snap-row${snap.id === nowId ? " is-current" : ""}`}>
                      <div className="snap-text">
                        <span className="snap-time">
                          {time}
                          <span className={`snap-kind kind-${snap.kind}`}>{KIND_LABEL[snap.kind]}</span>
                          {snap.id === nowId && <span className="snap-kind kind-now">Your saves now</span>}
                        </span>
                        <span className="set-hint">{timeAgo(snap.time, now)} · {snapshotSummary(snap)}</span>
                      </div>
                      <div className="snap-actions">
                        <button type="button" className="btn small" disabled={gameOpen || busy !== null || snap.current}
                          aria-label={`Restore the snapshot of ${time}`}
                          title={snap.current ? "Your saves are already as this snapshot has them" : gameOpen ? "Close the game first" : "Put every save back as it was then"}
                          onClick={() => { setRestored(null); setRestoring({ save, snapshot: snap }); }}>
                          Restore
                        </button>
                        <button type="button" className="icon-btn snap-delete" disabled={busy !== null} aria-label={`Delete the snapshot of ${time}`}
                          title="Delete" onClick={() => setDeleting({ save, snapshot: snap })}>
                          <Icon name={CONCEPT_ICON.delete} />
                        </button>
                      </div>
                    </li>
                  );
                })}
                {(hidden > 0 || showAll[save.id]) && save.snapshots.length > SNAPSHOTS_SHOWN && (
                  <li className="snap-more">
                    <button type="button" className="link-btn" onClick={() => setShowAll((all) => ({ ...all, [save.id]: !all[save.id] }))}>
                      {hidden > 0 ? `Show ${hidden} older` : "Show fewer"}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </Group>
        );
      })}
      <Group title="Options">
        <Row label="Automatic snapshots to keep" htmlFor={id}
          hint="Taken whenever the game saves: the newest is kept, plus this many older ones. 0 turns them off. Back Up Now and Before restore snapshots stay until you delete them."
          error={invalid ? "Enter a whole number from 0 to 100." : undefined}>
          <input id={id} type="number" min={0} max={100} step={1}
            value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={invalid} />
        </Row>
        <Row label="Save folder" htmlFor={id + "-folder"} wide
          // FE3H Recomp only runs on Windows, and Astris only on a Mac.
          hint={folder.trim() ? `Leave empty to find ${SAVES_FOUND}${PLATFORM === "windows" ? " and FE3H Recomp's" : ""} saves automatically.`
            : found.length ? <>Found: {found.map((f) => <code key={f} className="path">{f}</code>)}</>
            : `None found yet. ${SAVES_FOUND} are found automatically${PLATFORM === "windows" ? ", and FE3H Recomp's once it has run with Divine Pulse open" : ""}. Or paste the folder here.`}>
          <input id={id + "-folder"} type="text" value={folder} placeholder="Automatic" onChange={(e) => setFolder(e.target.value)} />
        </Row>
        {status && (
          <Row label="Snapshots folder" wide hint="Where the snapshots are kept, one folder each.">
            <span className="with-unit set-path">
              <code className="path">{status.folder}</code>
              <button type="button" className="btn small" onClick={open}>
                Open
              </button>
            </span>
          </Row>
        )}
      </Group>
      <Modal open={restoring !== null} onClose={closeRestore} title={restored ? "Saves restored" : "Restore saves?"} className="snap-confirm">
        {restoring && !restored && (
          <>
            <dl className="snap-compare">
              <dt>Restoring</dt>
              <dd>
                <strong>{snapshotTime(restoring.snapshot.time, true)}</strong>
                <span>{KIND_LABEL[restoring.snapshot.kind]} snapshot · {restoring.snapshot.files.length} save files</span>
              </dd>
              <dt>Replacing</dt>
              <dd>
                <strong>Your saves now</strong>
                <span>{restoring.save.current.time ? `Last saved ${snapshotTime(restoring.save.current.time)} (${timeAgo(restoring.save.current.time, now)})` : "No save files"}</span>
              </dd>
            </dl>
            {removedByRestore.length > 0 && (
              <p className="snap-warning">
                <Icon name={CONCEPT_ICON.warning} /> Removed, as they came after this snapshot: {listNames(removedByRestore, 6)}.
              </p>
            )}
            <p>Every slot, the autosave, the suspend save and the system file go back together. Your saves now are kept first, as a “Before restore” snapshot, so you can go back to them.</p>
            {gameOpen && <p className="snap-warning" role="alert"><Icon name={CONCEPT_ICON.warning} /> Close the game first.</p>}
            <div className="snap-confirm-actions">
              <button type="button" className="btn" disabled={busy !== null} onClick={closeRestore}>Cancel</button>
              <button type="button" className="btn primary" disabled={busy !== null || gameOpen} onClick={() => void restore()}>
                {busy ? "Restoring…" : "Restore"}
              </button>
            </div>
          </>
        )}
        {restored && (
          <>
            {restored.undone ? (
              <p role="status">Your saves are back as they were before the restore. Start the game and load a save to carry on.</p>
            ) : (
              <p role="status">
                Your saves are as they were on <strong>{snapshotTime(restored.time, true)}</strong>. Start the game and load a save to carry on.
                {restored.kept && " The saves you had are kept as “Before restore”."}
              </p>
            )}
            {restored.kept && !restored.undone && gameOpen && <p className="snap-warning" role="alert"><Icon name={CONCEPT_ICON.warning} /> Close the game first to undo the restore.</p>}
            <div className="snap-confirm-actions">
              {restored.kept && !restored.undone && (
                <button type="button" className="btn" disabled={busy !== null || gameOpen} onClick={() => void undoRestore()}>
                  {busy ? "Undoing…" : "Undo restore"}
                </button>
              )}
              <button type="button" className="btn primary" disabled={busy !== null} onClick={closeRestore}>Done</button>
            </div>
          </>
        )}
      </Modal>
      <Modal open={deleting !== null} onClose={() => { if (!busy) setDeleting(null); }} title="Delete snapshot?" className="snap-confirm">
        {deleting && (
          <>
            <p>
              {deleting.snapshot.kind === "restore"
                ? <>This is the copy of your saves from just before a restore: the way back to them. </>
                : deleting.snapshot.kind === "manual" ? <>You took this one with Back Up Now, so it isn't replaced automatically. </> : null}
              Delete the snapshot of {snapshotTime(deleting.snapshot.time, true)}? You can undo this for a few seconds. Your saves themselves aren’t touched.
            </p>
            <div className="snap-confirm-actions">
              <button type="button" className="btn" disabled={busy !== null} onClick={() => setDeleting(null)}>Cancel</button>
              <button type="button" className="btn danger" disabled={busy !== null} onClick={() => void remove()}>
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

/** Version and the data folder, so it's easy to back up, move to another PC, or find the log. Also shown in a window
 * from the game files gate, so its groups don't depend on the Settings page around them. */
/** Settings > Storage: how much disk space each part of the data folder and each run uses, with a way to free the
 * parts that can be freed: Deleted runs are erased here after a question; game save backups go to Game Saves, where
 * how many are kept is set and single snapshots are deleted. */
function StorageSection({ toasts, onSaves }: { toasts: ToastState; onSaves: () => void }) {
  const nav = useNav();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [erasing, setErasing] = useState(false);
  const eraseDeleted = async (bytes: number) => {
    let list;
    try {
      list = await api.deletedRuns();
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't list the deleted runs", body: (err as Error).message });
      return;
    }
    if (list.length === 0) { setRetry((n) => n + 1); return; }
    if (!confirm(eraseAllDeletedQuestion(list, bytes))) return;
    setErasing(true);
    let erased = 0;
    try {
      for (const r of list) { await api.eraseDeletedRun(r.entry); erased += 1; }
      toasts.push({ kind: "ok", title: `Erased ${plural(erased, "deleted run")}` });
    } catch (err) {
      toasts.push({ kind: "error", title: "Couldn't erase every deleted run", body: `${erased} of ${list.length} erased. ${(err as Error).message}` });
    } finally {
      setErasing(false);
      setRetry((n) => n + 1);
    }
  };
  useEffect(() => {
    let live = true;
    setFailed(false);
    api.storage().then((r) => { if (live) setReport(r); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [retry]);
  if (failed) return <p className="notice" role="alert">Couldn't measure the data folder. <button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Try again</button></p>;
  if (!report) return <p className="muted" role="status">Measuring the data folder…</p>;
  const top = Math.max(1, ...report.parts.map((p) => p.bytes));
  const runs = [...report.runs].sort((a, b) => (b.run_bytes + b.battles_bytes + b.set_aside_bytes) - (a.run_bytes + a.battles_bytes + a.set_aside_bytes));
  return (
    <>
      <Group
        title="Disk space"
        right={<button type="button" className="btn small" onClick={() => setRetry((n) => n + 1)}>Measure again</button>}
        note={<>{fileSize(report.total)} in all. The data folder is <code className="storage-folder">{report.folder}</code>; your game's own saves aren't counted.</>}
      >
        <ul className="storage-parts">
          {report.parts.map((p) => (
            <li key={p.id}>
              <span className="storage-label"><b>{p.label}</b>{p.note && <span className="set-hint">{p.note}</span>}</span>
              <span className="storage-bar" aria-hidden><span style={{ width: `${(100 * p.bytes) / top}%` }} /></span>
              <span className="storage-size" title={plural(p.files, "file")}>{fileSize(p.bytes)}</span>
              {p.id === "deleted-runs" && (
                <span className="storage-action">
                  <button type="button" className="link-btn" onClick={() => nav.go({ page: "runs" })} title="Restore or erase them one by one on Runs">See them</button>
                  <button type="button" className="btn small danger" disabled={erasing} onClick={() => eraseDeleted(p.bytes)} title="Erase every deleted run, with its battles, for good">Erase all</button>
                </span>
              )}
              {p.id === "save-backups" && (
                <span className="storage-action">
                  <button type="button" className="link-btn" onClick={onSaves} title="Choose how many backups are kept, or delete snapshots">Game Saves</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Group>
      <BackupGroup toasts={toasts} size={report.runs.reduce((n, r) => n + r.run_bytes + r.battles_bytes, 0)} runCount={report.runs.length} onChange={() => setRetry((n) => n + 1)} />
      {runs.length > 0 && (
        <Group title="By run" note="Each run's own files: the run itself, its recorded battles, and battles it set aside.">
          <div className="table-wrap">
            <table className="units storage-runs">
              <thead>
                <tr><th className="left">Run</th><th title="The run file: roster, plans and ruleset">Roster and plans</th><th>Battles</th><th>Set aside</th><th>In all</th></tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.run_id}>
                    <td className="left">{r.name}</td>
                    <td className="num">{fileSize(r.run_bytes)}</td>
                    <td className="num">{fileSize(r.battles_bytes)}</td>
                    <td className="num">{r.set_aside_bytes ? fileSize(r.set_aside_bytes) : "—"}</td>
                    <td className="num"><b>{fileSize(r.run_bytes + r.battles_bytes + r.set_aside_bytes)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Group>
      )}
    </>
  );
}

type SaveExport = { save_export?: (filename: string, jsonContent: string) => Promise<boolean> };

/** Back up everything: every run with its battles in one file, and Restore from a backup, after a question naming the
 * runs. Runs restored beside the ones here can be undone (they move to Deleted runs), as importing a run can. */
function BackupGroup({ toasts, size, runCount, onChange }: { toasts: ToastState; size: number; runCount: number; onChange: () => void }) {
  const [working, setWorking] = useState(false);
  const [pending, setPending] = useState<{ file: BackupFile; here: Set<string> } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const backUp = async () => {
    const native = (window as Window & { pywebview?: { api?: SaveExport } }).pywebview?.api;
    setWorking(true);
    try {
      if (!native?.save_export) throw new Error("The desktop save dialog is unavailable.");
      const file = await api.backup();
      const day = new Date().toISOString().slice(0, 10);
      if (await native.save_export(`Divine Pulse backup ${day}.json`, JSON.stringify(file))) {
        toasts.push({
          kind: file.skipped.length ? "error" : "ok",
          title: `Backed up ${plural(file.runs.length, "run")}`,
          body: file.skipped.length ? `Left out, as they couldn't be read: ${file.skipped.join(", ")}.` : undefined,
        });
      }
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't back up", body: (e as Error).message });
    } finally {
      setWorking(false);
    }
  };
  const read = async (chosen?: File) => {
    if (picker.current) picker.current.value = "";
    if (!chosen) return;
    try {
      const file = JSON.parse(await chosen.text()) as BackupFile;
      if (file?.format !== "divine-pulse-backup" || !Array.isArray(file.runs)) throw new Error("This isn't a Divine Pulse backup. A single run's file goes in Runs → Import.");
      const here = new Set((await api.runs()).runs.map((r) => r.name.trim().toLowerCase()));
      setPending({ file, here });
    } catch (e) {
      toasts.push({ kind: "error", title: `Couldn't read ${chosen.name}`, body: e instanceof SyntaxError ? "The file isn't JSON." : (e as Error).message });
    }
  };
  const restore = async (replace: boolean) => {
    if (!pending) return;
    setWorking(true);
    try {
      const result = await api.restoreBackup(pending.file, replace);
      setPending(null);
      onChange();
      const done = [result.added.length && `added ${plural(result.added.length, "run")}`, result.replaced.length && `replaced ${plural(result.replaced.length, "run")}`].filter(Boolean).join(", ");
      const added = result.added;
      toasts.push({
        kind: result.skipped.length ? "error" : "ok",
        title: done ? `Restored: ${done}` : "Nothing was restored",
        body: result.skipped.length ? `Skipped ${result.skipped.map((s) => `${s.name} (${s.why})`).join("; ")}.` : undefined,
        ...(added.length ? {
          ttl: 9000,
          action: {
            label: "Undo",
            run: () => {
              Promise.all(added.map((r) => api.deleteRun(r.id))).then(
                () => { onChange(); toasts.push({ kind: "info", title: `Moved ${plural(added.length, "restored run")} to Deleted runs` }); },
                (e: Error) => toasts.push({ kind: "error", title: "Couldn't undo the restore", body: e.message }),
              );
            },
          },
        } : {}),
      });
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't restore", body: (e as Error).message });
    } finally {
      setWorking(false);
    }
  };
  const same = pending ? pending.file.runs.filter((r) => pending.here.has(String(r.run?.name ?? "").trim().toLowerCase())).length : 0;
  return (
    <Group title="Back up" note="Every run, with its roster, plans, ruleset and recorded battles, in one file: before reinstalling, moving to another computer, or trying something risky. Deleted runs and set-aside battles are left out.">
      <div className="backup-actions">
        <button type="button" className="btn small" disabled={working || runCount === 0} onClick={() => void backUp()}>Back up everything…</button>
        <span className="set-hint">{plural(runCount, "run")}, about {fileSize(size)}</span>
        <button type="button" className="btn small" disabled={working} onClick={() => picker.current?.click()}>Restore from a backup…</button>
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => void read(e.target.files?.[0])} />
      </div>
      <Modal open={!!pending} onClose={() => { if (!working) setPending(null); }} title="Restore from a backup" icon={<Icon name={CONCEPT_ICON.runs} />} className="backup-restore">
        {pending && (
          <>
            <p>{plural(pending.file.runs.length, "run")} in this backup:</p>
            <ul className="backup-runs">
              {pending.file.runs.map((r, i) => {
                const name = String(r.run?.name ?? "A run");
                return (
                  <li key={`${name}-${i}`}>
                    <b>{name}</b> <span className="muted small">{plural(Array.isArray(r.battles) ? r.battles.length : 0, "battle")}{pending.here.has(name.trim().toLowerCase()) ? " · a run here has this name" : ""}</span>
                  </li>
                );
              })}
            </ul>
            <p className="set-hint">
              {same
                ? `Add beside keeps the runs here and names the restored ones "(restored)". Replace puts ${plural(same, "run")} here back as the backup has ${same === 1 ? "it" : "them"}, battles and all, and can't be undone.`
                : "They are added beside the runs here."}
            </p>
            <div className="backup-restore-actions">
              <button type="button" className="btn primary" disabled={working} onClick={() => void restore(false)}>Add beside the runs here</button>
              {same > 0 && <button type="button" className="btn danger" disabled={working} onClick={() => void restore(true)}>Replace {plural(same, "run")} with the same name</button>}
              <button type="button" className="btn" disabled={working} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </>
        )}
      </Modal>
    </Group>
  );
}

export function AboutSection({ toasts }: { toasts: ToastState }) {
  const reference = useReference();
  const [about, setAbout] = useState<About | null>(null);
  useEffect(() => {
    let live = true;
    api.about().then((a) => { if (live) setAbout(a); }, () => { if (live) setAbout(null); });
    return () => { live = false; };
  }, []);
  if (!about) return null;
  // platform.ts is the one source for which computer this is (the tracker's, as the page is only shown there).
  const mac = IS_MAC;
  const program = IS_LINUX ? "the Divine Pulse program" : "Divine Pulse.exe";
  const open = async () => {
    try {
      await api.openDataFolder();
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't open the folder", body: (e as Error).message });
    }
  };
  return (
    <div className="set-about">
      <Group title="This copy">
        <Row label="Version">
          <span className="set-value">{about.version} · {PLATFORM_NAME[PLATFORM]}</span>
        </Row>
        <Row
          label="Data folder"
          wide
          hint={mac
            // The Mac app keeps it in Application Support; there is no folder beside the app to use instead.
            ? <>Runs, battles, settings and the log (tracker.log). To move to another Mac, copy this folder to the same place there.</>
            : <>Runs, battles, settings and the log (tracker.log). To move to another PC, copy this folder to the same place there, or put it next to {program} as a folder named <code>data</code>.</>}
        >
          <span className="with-unit set-path">
            <code className="path">{about.data_dir}</code>
            <button type="button" className="btn small" onClick={open}>
              Open
            </button>
          </span>
        </Row>
        <Row
          label="Problem report"
          wide
          hint="One block of text to paste into a bug report: the version, the computer, what the tracker found, and the log's latest warnings and errors. Your home folder and user name are hidden, and nothing is sent anywhere."
        >
          <ProblemReportButton toasts={toasts} />
        </Row>
      </Group>
      <Group title="Tracking and reference notes">
        <div className="set-prose">
          <p>Battles are recorded while the tracker reads the game. Each one is filed in History when it ends.</p>
          <p>Battle outlook is a rough chance of winning. It goes up as enemies go down (5 of 10 enemies down) and with level-ups. It compares how healthy each side is, unit by unit (Your Units 80% HP, Enemy Units 60%). It goes down as your units fall, and when a unit is low on HP with enemies in reach (Dimitri 8/28 HP, 2 enemies in reach). Losing Byleth or a house leader loses the battle.</p>
          <p>For eBST, Offense and Defense each count as one value: Auto uses the higher of the pair, Flex the average. Click HP, Mv, Dex, Spd, Lck or Cha to count it too. eBST is everything counted added up and divided by how many went in.</p>
          <p>Return a lost item to its owner for +20 support. Liked gifts give +20, neutral +10, disliked nothing. Anyone not listed is neutral.</p>
          {reference && <Sources sources={reference.sources} />}
        </div>
      </Group>
      <Group title="Credits">
        <div className="set-prose">
          <p>
            A fan-made tool, not affiliated with or endorsed by Nintendo, Intelligent Systems or Koei Tecmo. <i>Fire Emblem: Three Houses</i> and
            its artwork are © Nintendo / Intelligent Systems / Koei Tecmo.
          </p>
          <ul className="plain-list credits">
            {CREDITS.map(([name, what]) => (
              <li key={name}>
                <b>{name}</b>: {what}
              </li>
            ))}
          </ul>
          <p className="credits">Support availability and class-change notes: text from <i>List of supports in Fire Emblem: Three Houses</i> and <i>Class change</i>, <a href="https://fireemblemwiki.org">Fire Emblem Wiki</a>, by Fire Emblem Wiki contributors; page histories: <a href="https://fireemblemwiki.org/w/index.php?title=List_of_supports_in_Fire_Emblem:_Three_Houses&amp;action=history">List of supports</a>, <a href="https://fireemblemwiki.org/w/index.php?title=Class_change&amp;action=history">Class change</a>; licensed under <a href="https://www.gnu.org/licenses/fdl-1.3.txt">GNU Free Documentation License 1.3</a>; modified by reformatting and abridgment.</p>
          <p className="set-hint">
            The open-source software bundled with the tracker and its licenses are listed in <i>Third-party notices.txt</i>{mac
              ? <> inside the app: Control-click <i>Divine Pulse.app</i>, choose Show Package Contents, and open Contents › Resources.</>
              : " next to the program."}
          </p>
        </div>
      </Group>
    </div>
  );
}

/** Copy problem report: the report in a window to read first, then Copy. */
function ProblemReportButton({ toasts }: { toasts: ToastState }) {
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const show = async () => {
    setOpen(true);
    setText(null);
    setFailed(null);
    try {
      setText((await api.problemReport()).text);
    } catch (e) {
      setFailed((e as Error).message);
    }
  };
  const copy = async () => {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      toasts.push({ kind: "ok", title: "Problem report copied", body: "Paste it into the bug report." });
      setOpen(false);
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't copy the report", body: (e as Error).message });
    }
  };
  return (
    <>
      <button type="button" className="btn small" onClick={() => void show()}>Copy problem report…</button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Problem report"
        icon={<Icon name={CONCEPT_ICON.info} />}
        className="problem-report"
        footer={
          <div className="problem-report-actions">
            <span className="muted small">This is exactly what will be copied. Nothing is sent anywhere.</span>
            <button type="button" className="btn primary" onClick={() => void copy()} disabled={text === null}>Copy</button>
          </div>
        }
      >
        {failed ? (
          <div role="alert">
            <p>The report couldn't be put together: {failed}</p>
            <button type="button" className="btn small" onClick={() => void show()}>Try again</button>
          </div>
        ) : text === null ? (
          <p role="status" aria-busy="true">Putting the report together…</p>
        ) : (
          <pre className="problem-report-text" tabIndex={0}>{text}</pre>
        )}
      </Modal>
    </>
  );
}

/** Where the tracker's game data and mechanics come from (docs/third-party-notices.md has the details). */
const CREDITS: [string, string][] = [
  ["Your game files", "all imported game data"],
  ["Three Houses Research Group", "the game's file formats, and terrain and battle names (bsic map editor, MIT License)"],
  ["fe3h.com, Samurai Gamers, Corridors of Time, FE Universe", "game mechanics: linked attacks, terrain, classes, hit rolls"],
  ["Phosphor Icons", "the app's icons (MIT License)"],
];
