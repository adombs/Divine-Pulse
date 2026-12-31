import { CONCEPT_ICON } from "./icons/concepts";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, AutoStatus, Battle, type GameAssetsJob } from "./api";
import { useEvents } from "./useEvents";
import { useBootstrap } from "./useBootstrap";
import { toHash } from "./routes";
import { LAST_PLACE_KEY, placeToKeep, readLastPlace, resumeRoute } from "./resume";
import { keepChoice, storedRaw } from "./keptChoices";
import { useBattleSync } from "./useBattleSync";
import { Home } from "./components/Home";
import { Icon } from "./components/Icon";
import { Sidebar } from "./components/Sidebar";
import { QuickSearch } from "./components/QuickSearch";
import { ShortcutSheet, useAppShortcuts } from "./components/Shortcuts";
import { keyLabel, IS_MAC } from "./platform";
import "./components/sidebar-motion.css";
import { DuplicateEvent, refreshDuplicates, restoreDuplicates, setDuplicateRun } from "./duplicateBattles";
import { ToastContext, Toasts, useToasts } from "./components/Toasts";
import { RunIcon, runIconUrl } from "./components/ui";
import { PortraitPhaseContext, useAppearance } from "./appearance";
import { showPart2 } from "./portraits";
import { rosterUnits } from "./roster";
import { featuresOf, GAME_FEATURES, unitsOfGame } from "./games";
import { GameFeaturesContext } from "./gameContext";
import { NavProvider, Page, useNavState } from "./nav";
import { PeopleFiltersContext, RunLoadedContext, usePeopleFiltersState } from "./filters";
import { gameAssetsAvailable, gameAssetUrl, loadGameAssetsStatus, onGameAssetsChange } from "./gameAssets";
import { GameAssetAlert } from "./components/GameAssetAlert";
import { UpdateBanner } from "./components/UpdateBanner";
import { acceptUpdate, loadUpdate, setUpdateDismissed } from "./updateStatus";
import type { UpdateStatus } from "./api";
import { reportAssetIssue } from "./requiredAssets";
import { GameFilesGate } from "./components/GameFilesGate";
import { SavePrompt } from "./components/SavePrompt";
import { loadPortraitIndex } from "./portraits";
import { loadReferenceIcons } from "./reference/icons";
import { loadBattleIndexes } from "./components/battle/factions";
import { loadScenarioText } from "./components/battle/scenarios";

const BattlePage = lazy(() => import("./components/battle/BattlePage").then((module) => ({ default: module.BattlePage })));
const Dashboard = lazy(() => import("./components/Dashboard").then((module) => ({ default: module.Dashboard })));
const Runs = lazy(() => import("./components/Runs").then((module) => ({ default: module.Runs })));
const SettingsPage = lazy(() => import("./components/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const HistoryPage = lazy(() => import("./components/HistoryPage").then((module) => ({ default: module.HistoryPage })));
const ArchivePage = lazy(() => import("./components/reference/ArchivePage").then((module) => ({ default: module.ArchivePage })));
const SupportsPage = lazy(() => import("./components/reference/SupportsPage").then((module) => ({ default: module.SupportsPage })));

/** How long a unit's row on the Roster flashes after the tracker changes it (tr.flash in styles/roster.css). */
const FLASH_MS = 1600;

/** Units whose loss ends the battle in defeat (as CRITICAL in backend/app/domain/battle.py). */
const CRITICAL_UNITS = new Set(["byleth", "edelgard", "dimitri", "claude"]);

const PAGES: { id: Page; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "roster", label: "Roster" },
  { id: "battle", label: "Battle" },
  { id: "history", label: "History" },
  { id: "archive", label: "Archive" },
  { id: "supports", label: "Supports" },
  { id: "runs", label: "Runs" },
  { id: "settings", label: "Settings" },
];

/** Pages showing a run's data: hidden until a run is loaded in this session. */
const RUN_PAGES = new Set<Page>(["roster", "battle", "history", "runs"]);

function statusText(a: AutoStatus | null): string {
  if (!a) return "Starting…";
  switch (a.state) {
    case "no_run": return "No active run";
    case "error": return "Tracking unavailable";
    case "off": return "Tracking off";
    // At the game's title screen the tracker says so (no save loaded yet), with nothing seen.
    case "watching": return a.seeing ? `Tracking · ${a.seeing}` : a.message ? "Waiting for a save" : "Tracking game";
    case "held": return "Paused · save from another run";
  }
}

export default function App() {
  const [assetsVersion, setAssetsVersion] = useState(0);
  const [assetsAvailable, setAssetsAvailable] = useState<boolean | null>(null);
  const [indexesReady, setIndexesReady] = useState(false);
  const [indexError, setIndexError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const unsubscribe = onGameAssetsChange((status) => { setAssetsVersion((v) => v + 1); setAssetsAvailable(status.available); });
    // useEvents reloads the status when an import finishes or the files are removed.
    void loadGameAssetsStatus().then((status) => { if (live) setAssetsAvailable(status.available); });
    return () => { live = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    let generation = 0;
    const load = () => {
      const current = ++generation;
      setIndexesReady(false);
      setIndexError(null);
      if (!gameAssetsAvailable()) return;
      void Promise.all([loadPortraitIndex(), loadReferenceIcons(), loadBattleIndexes(), loadScenarioText()])
        .then(() => { if (current === generation) setIndexesReady(true); })
        .catch((error: unknown) => { if (current === generation) setIndexError(error instanceof Error ? error.message : String(error)); });
    };
    const offAssets = onGameAssetsChange(load);
    void loadGameAssetsStatus().then((status) => {
      if (status.available) load();
    }).catch((error: unknown) => setIndexError(error instanceof Error ? error.message : String(error)));
    return () => { generation++; offAssets(); };
  }, []);
  useEffect(() => {
    let live = true;
    for (const name of ["wall", "grid", ...["floor", "forest", "thicket", "cover", "sand", "water", "shoal", "heal", "hazard", "siege", "fliers", "impassable"].map((n) => `tile-${n}`)]) {
      const property = `--map-${name}`;
      document.documentElement.style.removeProperty(property);
      if (!gameAssetsAvailable()) continue;
      const url = gameAssetUrl(`images/map/minimap-pieces/${name}.png`);
      const image = new Image();
      image.onload = () => { if (live) document.documentElement.style.setProperty(property, `url("${url}")`); };
      image.onerror = () => { if (live) reportAssetIssue(`images/map/minimap-pieces/${name}.png`, "unreadable"); };
      image.src = url;
    }
    return () => { live = false; };
  }, [assetsVersion]);
  const nav = useNavState();
  const { go: goNav } = nav;
  const wasGated = useRef(false);
  useEffect(() => {
    if (assetsAvailable === false) wasGated.current = true;
    if (assetsAvailable && wasGated.current) {
      wasGated.current = false;
      goNav({ page: "home" }, { replace: true });
    }
  }, [assetsAvailable, goNav]);
  const routeId = nav.route.id;
  const page = nav.route.page;
  // Settings names its section in the address, so its button does nothing while it is open.
  const setPage = (p: Page) => { if (p !== "settings" || page !== "settings") nav.go({ page: p }); };
  const bootstrap = useBootstrap();
  const { runs, activeRunId, loaded, auto } = bootstrap;
  // Another game's units say so, so nothing looks them up in Three Houses' data by name.
  const activeGame = runs.find((r) => r.id === activeRunId)?.game;
  const units = useMemo(() => unitsOfGame(bootstrap.units, activeGame), [bootstrap.units, activeGame]);
  const { loadRuns, loadUnits, loadAuto, retryStartup } = bootstrap;
  const peopleFilters = usePeopleFiltersState(loaded);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  const appearance = useAppearance();
  const toasts = useToasts();
  const { push: pushToast } = toasts;
  const [importJob, setImportJob] = useState<GameAssetsJob | null>(null);
  const previousImport = useRef<GameAssetsJob["state"] | null>(null);
  const updateImport = useCallback((job: GameAssetsJob | null) => {
    if (previousImport.current === "running" && job?.state === "done") {
      pushToast({ kind: "ok", title: "Game files imported" });
    } else if (previousImport.current === "running" && job?.state === "failed") {
      pushToast({ kind: "error", title: "Game file import failed", body: `${job.error || "The import could not be completed."} Check the dump folder and try again.` });
    }
    previousImport.current = job?.state ?? null;
    setImportJob(job);
  }, [pushToast]);
  useEffect(() => {
    let live = true;
    void api.gameFilesStatus().then((status) => { if (live && previousImport.current === null) updateImport(status.job ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [updateImport]);
  useEffect(() => {
    if (importJob?.state !== "running") return;
    let live = true;
    const timer = window.setInterval(() => {
      void api.gameFilesStatus().then((status) => { if (live && previousImport.current === "running") updateImport(status.job ?? null); }).catch(() => {});
    }, 1000);
    return () => { live = false; window.clearInterval(timer); };
  }, [importJob?.state, updateImport]);
  const refreshAuto = useCallback(async () => {
    try {
      await loadAuto();
    } catch (error) {
      pushToast({
        kind: "error",
        title: "Couldn't refresh tracker status",
        body: error instanceof Error ? error.message : String(error),
        action: { label: "Retry", run: () => { void refreshAuto(); } },
      });
    }
  }, [loadAuto, pushToast]);

  const battleSync = useBattleSync(activeRunId, {
    missingRecording: () => {
      pushToast({ kind: "warning", title: "This battle is no longer in the history" });
      goNav({ page: "history" }, { replace: true });
    },
    failedRecording: () => {
      pushToast({ kind: "error", title: "Couldn't load this battle recording" });
      goNav({ page: "history" }, { replace: true });
    },
  });
  const { battle, recording, loadBattle, loadRecording } = battleSync;
  const [battleVersion, setBattleVersion] = useState(0);
  const redirectedBattles = useRef(new Set<string>());
  useEffect(() => { void loadBattle(); }, [activeRunId, loadBattle]);
  useEffect(() => { setDuplicateRun(activeRunId); }, [activeRunId]);

  useEffect(() => { void loadUpdate(); }, []);

  // Saves that couldn't be read, and whether a backup stood in: with the connection, or as a page finds one.
  const showNotices = (data: unknown) => {
    const notices = (data as { notices?: unknown } | null)?.notices;
    if (Array.isArray(notices)) notices.forEach((notice) => toasts.push({ kind: "warning", title: String(notice), ttl: 20000 }));
  };
  const connected = useEvents({
    update: (data) => acceptUpdate(data as UpdateStatus | null),
    game_assets: (data) => updateImport((data as { job?: GameAssetsJob }).job ?? null),
    notices: showNotices,
    hello: (data) => {
      showNotices(data);
      return Promise.all([loadRuns(), loadUnits(), loadAuto(), loadBattle()]).then(() => undefined);
    },
    battle: (data) => {
      // The history only changes when a battle ends or one is deleted, not on every update of the live battle.
      const d = data as { active?: boolean; history?: boolean } | null;
      // The units' run scores change with it.
      const refresh = Promise.all([loadBattle(), loadRuns(), ...(!d?.active || d.history ? [loadUnits()] : [])]).then(() => undefined);
      if (!d?.active || d.history) setBattleVersion((v) => v + 1);
      if (!d?.active || d.history) void refreshDuplicates();
      return refresh;
    },
    duplicate_battles: (data) => {
      const d = data as DuplicateEvent | null;
      if (!d || !Array.isArray(d.discarded)) return;
      void refreshDuplicates();
      setBattleVersion((v) => v + 1);
      toasts.push({
        kind: "info",
        title: `Kept the turn ${d.kept_turn} copy of ${d.name}`,
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            restoreDuplicates(d.run_id, d.discarded)
              .then(() => setBattleVersion((v) => v + 1))
              .catch((e) => toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message }));
          },
        },
      });
    },
    runs_changed: () => loadRuns(),
    units_changed: (data) => {
      const d = data as { run_id: string; unit_key?: string } | null;
      const refresh = Promise.all([
        ...(d?.run_id === activeRunId ? [loadUnits()] : []),
        loadRuns(),
      ]).then(() => undefined);
      if (d?.unit_key) {
        // A second change restarts the flash: the first one's timer mustn't end the new one early.
        setFlashKey(d.unit_key);
        window.clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => setFlashKey(null), FLASH_MS);
      }
      return refresh;
    },
    auto: (data) => bootstrap.acceptAuto(data as AutoStatus),
    roster_warning: (data) => {
      const { message } = data as { message: string };
      pushToast({ kind: "warning", title: "Roster update", body: message });
    },
  });

  // Open the Battle page once per live battle in this session.
  const battleActive = battle?.active === true;
  useEffect(() => {
    if (!loaded || !battleActive || !battle) return;
    const key = `divine-pulse:battle-page-redirected:${battle.run_id}:${battle.id}`;
    if (redirectedBattles.current.has(key)) return;
    redirectedBattles.current.add(key);
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Private/locked-down storage should not stop the page from following a new battle.
    }
    goNav({ page: "battle" });
  }, [battle, battleActive, goNav, loaded]);

  // Battle alerts: a unit leaving the battle (it may have fallen) or a Divine Pulse. Only for events that
  // arrive while the app is open, not those already in the battle when it loads.
  const seenEvents = useRef<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!battle) {
      seenEvents.current = null;
      return;
    }
    const seen = seenEvents.current;
    if (loaded && seen?.id === battle.id) {
      for (const e of battle.events.slice(seen.count)) {
        if (e.kind === "left") {
          const critical = e.unit !== undefined && e.unit !== null && CRITICAL_UNITS.has(e.unit);
          toasts.push(
            critical
              ? { kind: "error", title: e.text, body: "Losing them loses the battle, unless you turn back time with Divine Pulse." }
              : { kind: "warning", title: e.text, body: "It may have fallen: check the map." },
          );
        }
        else if (e.kind === "divine_pulse") toasts.push({ kind: "info", title: "Divine Pulse used", body: e.text, ttl: 4000 });
      }
    }
    seenEvents.current = { id: battle.id, count: battle.events.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle]);

  const activeRun = loaded ? runs.find((r) => r.id === activeRunId) ?? null : null;
  const iconRoute = runs.find((r) => r.id === activeRunId)?.route;
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) return;
    const bundled = runIconUrl(iconRoute);
    if (!bundled || !gameAssetsAvailable()) return;
    icon.onerror = () => { icon.onerror = null; icon.removeAttribute("href"); reportAssetIssue(bundled, "unreadable"); };
    icon.href = gameAssetUrl(bundled);
  }, [iconRoute, assetsVersion]);

  // The app opens on Home, asking for a run to load. Preserve an explicitly addressed
  // recording so loading a run can honour a #/battle/<id> bookmark.
  useEffect(() => {
    if (nav.route.page === "home") nav.go({ page: "home" }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On start: Where I left off. Once startup has read the runs, load the run kept with the last address and reopen it,
  // unless the app was opened at an address of its own (a link to another battle than the one last open). Until that is settled nothing is kept, so the
  // Home the app opens on can't replace the place to go back to.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || bootstrap.startup.loading || bootstrap.startup.error) return;
    resumed.current = true;
    const place = readLastPlace(storedRaw(LAST_PLACE_KEY));
    if (appearance.appearance.onStart !== "resume" || (nav.route.page === "battle" && nav.route.id && toHash(nav.route) !== place?.hash)) return;
    const route = resumeRoute(place, runs.map((r) => r.id), activeRunId);
    if (!route || !activeRunId) return;
    void switchRun(activeRunId).then(
      () => nav.go(route, { replace: true }),
      () => { /* Couldn't load it: stay on Home, where Load a run still works. */ },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootstrap.startup.loading, bootstrap.startup.error]);
  useEffect(() => {
    if (!resumed.current || !loaded) return;
    const place = placeToKeep(nav.route, activeRunId);
    if (place) keepChoice(LAST_PLACE_KEY, place);
  }, [activeRunId, loaded, nav.route]);

  // Without a loaded run only the reference pages are open; anything else goes back to Home.
  // A loaded run of another game also leaves out the pages that are only about Three Houses (or about battles).
  // So does having no imported files, which only a run of another game can be open without.
  const features = featuresOf(activeRun);
  const hidden = assetsAvailable ? features.hiddenPages : featuresOf({ game: activeGame }).hiddenPages;
  const pages = (loaded ? PAGES : PAGES.filter((p) => !RUN_PAGES.has(p.id))).filter((p) => !hidden.includes(p.id));
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    if (!loaded && RUN_PAGES.has(page) && !(page === "battle" && nav.route.id)) nav.go({ page: "home" }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, page]);
  useEffect(() => {
    if (hidden.includes(page)) nav.go({ page: loaded ? "roster" : "home" }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, page]);

  // Resolve a direct canonical recording link after its run has loaded. The request token in
  // loadRecording ignores stale replies after a run switch or a live battle begins.
  useEffect(() => {
    const id = routeId;
    if (!loaded || page !== "battle" || !id || !activeRunId) return;
    if (battleActive) {
      goNav({ page: "battle" }, { replace: true });
      return;
    }
    if (recording?.id !== id) void loadRecording(id, activeRunId);
  }, [activeRunId, battleActive, goNav, loadRecording, loaded, page, recording?.id, routeId]);

  const [reopenSavePrompt, setReopenSavePrompt] = useState(0);
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  const closeSearch = useCallback(() => setSearching(false), []);
  const searchKeys = keyLabel([IS_MAC ? "Cmd" : "Ctrl", "K"]);
  const switchRun = async (id: string) => {
    await bootstrap.switchRun(id);
    battleSync.setRun(id);
    await loadBattle();
  };
  // Undo of deleting the run in use puts it back in use, unless another run was loaded since: that one stays.
  const inUse = useRef<string | null>(null);
  inUse.current = loaded ? activeRunId : null;
  const reuseRun = (id: string, deleted: string) => {
    if (!inUse.current || inUse.current === deleted) void switchRun(id);
  };

  const openRecording = useCallback((selected: Battle, at?: string) => {
    if (!battleSync.openRecording(selected)) return;
    nav.go({ page: "battle", id: selected.id, q: at });
  }, [battleSync.openRecording, nav]);

  const deleteRecording = useCallback(async () => {
    if (!recording || !activeRunId || !confirm(`Delete this battle (${new Date(recording.started_at).toLocaleString()}) from the history?`)) return;
    try {
      const run = activeRunId;
      const id = recording.id;
      await api.deleteBattle(run, id);
      battleSync.clearRecording();
      setBattleVersion((v) => v + 1);
      nav.go({ page: "history" }, { replace: true });
      toasts.push({
        kind: "info",
        title: "Deleted the battle",
        ttl: 9000,
        action: {
          label: "Undo",
          run: () => {
            restoreDuplicates(run, [id])
              .then(() => setBattleVersion((v) => v + 1))
              .catch((e) => toasts.push({ kind: "error", title: "Couldn't undo", body: (e as Error).message }));
          },
        },
      });
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't delete the battle", body: (e as Error).message });
    }
  }, [activeRunId, battleSync.clearRecording, nav, recording, toasts]);

  const battleAvailable = battleActive || recording !== null;
  useAppShortcuts({ pages: pages.map((p) => p.id).filter((id) => id !== "battle" || battleAvailable), go: setPage, onSheet: () => setSheetOpen(true) });
  const status = connected ? statusText(auto && !loaded ? { ...auto, seeing: null } : auto) : "Tracker disconnected";
  const tracking = connected && auto?.state === "watching";
  const portraitPhase = appearance.appearance.portraits;
  const part2 = showPart2(portraitPhase, units);
  // The Roster follows the game's army (plus the dead); everything about history keeps every stored unit.
  const roster = useMemo(() => rosterUnits(units), [units]);

  if (assetsAvailable === null) return null;
  const openRun = async (id: string) => {
    await switchRun(id);
    void loadRuns();
    nav.go({ page: "roster" });
  };
  const gate = <GameFilesGate toasts={toasts} runs={runs} onOpenRun={openRun} />;
  // A game that needs no imported files (Awakening) opens without them.
  if (!assetsAvailable && GAME_FEATURES[activeGame ?? "fe3h"]?.reference !== false) {
    return bootstrap.startup.loading ? null : gate;
  }
  if (assetsAvailable && !indexesReady) return indexError ? <><div className="startup-error" role="alert">Game files could not be loaded: {indexError}</div>{gate}</> : <main className="game-files-gate"><p role="status">Loading game files…</p></main>;
  if (assetsAvailable && wasGated.current) return null;

  return (
    <ToastContext.Provider value={toasts}>
    <NavProvider nav={nav}>
    <PeopleFiltersContext.Provider value={peopleFilters}>
    <RunLoadedContext.Provider value={loaded}>
    <PortraitPhaseContext.Provider value={portraitPhase}>
    <GameFeaturesContext.Provider value={features}>
    <div className="app nav-collapsed">
      <Sidebar>
        <div className="side-banner" title={activeRun?.name ?? "Divine Pulse"}>
          <RunIcon route={activeRun?.route} />
          <span className="banner-title">{activeRun?.name ?? "Divine Pulse"}</span>
        </div>
        <nav id="sidebar-pages" className="side-tabs" aria-label="Pages">
          {pages.map((p) => (
            <button
              key={p.id}
              className={`${page === p.id ? "side-tab active" : "side-tab"}${p.id === "battle" && !battleAvailable ? " disabled" : ""}`}
              onClick={() => setPage(p.id)}
              disabled={p.id === "battle" && !battleAvailable}
              aria-disabled={p.id === "battle" && !battleAvailable ? true : undefined}
              aria-current={page === p.id ? "page" : undefined}
              title={p.id === "battle" && !battleAvailable ? "Start a battle or open one from History" : undefined}
              aria-label={p.id === "battle" && !battleAvailable ? "Battle unavailable: start a battle or open one from History" : p.label}
            >
              <span className="side-diamond">
                <Icon name={CONCEPT_ICON[p.id]} />
              </span>
              <span className="side-label">{p.label}</span>
              {p.id === "battle" && battle && <span className="live-dot" title="Battle in progress" />}
            </button>
          ))}
          <button type="button" className="side-tab" onClick={openSearch} title={`Search (${searchKeys})`} aria-label="Search" aria-haspopup="dialog">
            <span className="side-diamond">
              <Icon name={CONCEPT_ICON.search} />
            </span>
            <span className="side-label">Search</span>
          </button>
        </nav>
        <div className="side-foot">
          {importJob?.state === "running" && <button type="button" className="link-btn auto-status" title={`Importing game files ${importJob.done}/${importJob.total}`} aria-label={`Importing game files${importJob.total > 0 ? ` ${importJob.done}/${importJob.total}` : ""}; open Game files`} onClick={() => nav.go({ page: "settings", tab: "game-files" })}>
            <Icon name={CONCEPT_ICON.settings} /><span className="status-text">Importing game files{importJob.total > 0 ? ` ${importJob.done}/${importJob.total}` : "\u2026"}</span>
          </button>}
          {auto?.state === "held" && connected ? (
            <button type="button" className="link-btn auto-status" role="status" title={auto.message} onClick={() => setReopenSavePrompt((n) => n + 1)}>
              <span className="dot offline" />
              <span className="status-text">{status}</span>
            </button>
          ) : (
            <div className={`auto-status ${auto?.state === "watching" ? "on" : ""} ${auto?.seeing ? "seeing" : ""}`} role="status" title={auto?.state === "error" && connected ? auto.message : status}>
              <span className={tracking ? "dot online" : "dot offline"} />
              <span className="status-text">{status}</span>
            </div>
          )}
        </div>
      </Sidebar>

      <ShortcutSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
      <QuickSearch
        open={searching}
        onOpen={openSearch}
        onClose={closeSearch}
        pages={pages.filter((p) => p.id !== "battle" || battleAvailable)}
        units={loaded ? roster : []}
        runs={loaded ? runs : []}
        runId={loaded ? activeRunId : null}
        battleVersion={battleVersion}
      />

      <main className="sheet">
        {features.reference && <GameAssetAlert onGameFiles={() => nav.go({ page: "settings", tab: "game-files" })} />}
        <UpdateBanner />
        <ErrorBoundary resetKey={`${page}/${routeId ?? ""}/${assetsVersion}`}>
        {bootstrap.startup.error && (
          <div className="startup-error" role="alert">
            <span>Couldn't start the tracker: {bootstrap.startup.error}</span>
            <button type="button" className="btn" onClick={() => void retryStartup()} disabled={bootstrap.startup.loading}>
              {bootstrap.startup.loading ? "Retrying…" : "Retry"}
            </button>
          </div>
        )}
          <Suspense fallback={null}>
            {(page === "home" || (!loaded && page === "battle" && !!nav.route.id)) && (
              <Home runs={runs} ready={bootstrap.runsRead} activeRunId={activeRunId} loaded={loaded} battleVersion={battleVersion} toasts={toasts} onSwitchRun={switchRun} onRunsChanged={loadRuns} />
            )}
            {loaded && page === "roster" && (
              <Dashboard
                run={activeRun}
                units={roster}
                flashKey={flashKey}
                part2={part2}
                onGoToRuns={() => setPage("runs")}
                toasts={toasts}
                battleVersion={battleVersion}
              />
            )}
            {loaded && page === "battle" && (
              <BattlePage
                battle={battle}
                recording={recording}
                runId={activeRunId}
                version={battleVersion}
                units={units}
                part2={part2}
                mapLook={{ mine: appearance.appearance.mapMine, others: appearance.appearance.mapOthers, myFaces: appearance.appearance.myUnitFaces, otherFaces: appearance.appearance.otherUnitFaces }}
                replaySpeed={appearance.appearance.replaySpeed}
                onReplaySpeed={(replaySpeed) => appearance.update({ replaySpeed })}
                groupActions={appearance.appearance.groupActions}
                actionStagger={appearance.appearance.staggerActions ? appearance.appearance.actionStagger : 0}
                cameraPan={{ speed: appearance.appearance.panSpeed, margin: appearance.appearance.panMargin }}
                at={recording?.id === nav.route.id ? nav.route.q : null}
                fell={recording?.id === nav.route.id ? nav.route.fell : null}
                moment={recording?.id === nav.route.id ? nav.route.moment : null}
                onDeleteRecording={deleteRecording}
                route={iconRoute}
                runName={activeRun?.name}
              />
            )}
            {loaded && page === "history" && (
              <HistoryPage
                runId={activeRunId}
                live={battle}
                version={battleVersion}
                units={units}
                part2={part2}
                runName={activeRun?.name}
                route={iconRoute}
                onOpenRecording={openRecording}
              />
            )}
            {page === "archive" && <ArchivePage units={units} part2={part2} runId={loaded ? activeRunId : null} battleVersion={battleVersion} />}
            {page === "supports" && <SupportsPage units={units} part2={part2} />}
            {loaded && page === "runs" && <Runs runs={runs} activeRunId={activeRunId} onActivate={switchRun} onReuse={reuseRun} toasts={toasts} battleVersion={battleVersion} />}
            {page === "settings" && (
              <SettingsPage
                appearance={appearance}
                toasts={toasts}
                onSaved={(s) => {
                  bootstrap.setSettings(s);
                  setUpdateDismissed(s.update_dismissed);
                  void refreshAuto();
                }}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>

      <SavePrompt prompt={connected ? auto?.save_prompt ?? null : null} runs={runs} reopen={reopenSavePrompt} onSwitchRun={switchRun} toasts={toasts} />
      <Toasts state={toasts} />
    </div>
    </GameFeaturesContext.Provider>
    </PortraitPhaseContext.Provider>
    </RunLoadedContext.Provider>
    </PeopleFiltersContext.Provider>
    </NavProvider>
    </ToastContext.Provider>
  );
}
