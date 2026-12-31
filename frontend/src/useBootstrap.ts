import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { AutoStatus, RunSummary, Settings, Unit } from "./api";
import { createUnitsLoader, requestGate } from "./requestGate";
import { createStartupController } from "./startup";
import type { StartupState } from "./startup";
import { isCompanion, runIsOpen } from "./companion";

export function useBootstrap() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  /** Whether the runs have been read once; an empty list before that doesn't mean there are none. */
  const [runsRead, setRunsRead] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [loadedRunId, setLoadedRunId] = useState<string | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [auto, setAuto] = useState<AutoStatus | null>(null);
  const [startup, setStartup] = useState<StartupState>({ loading: true, error: null });
  const loaded = runIsOpen(activeRunId, loadedRunId);
  const runsGate = useRef(requestGate());
  const unitsLoader = useRef<ReturnType<typeof createUnitsLoader> | null>(null);
  if (!unitsLoader.current) unitsLoader.current = createUnitsLoader(api.units, setUnits);

  const loadRuns = useCallback(async () => {
    const isCurrent = runsGate.current.start();
    const result = await api.runs();
    if (!isCurrent()) return;
    setRuns(result.runs);
    setRunsRead(true);
    setActiveRunId(result.active_run_id);
  }, []);
  const loadAuto = useCallback(async () => setAuto(await api.auto()), []);

  const loadUnits = useCallback(() => unitsLoader.current!.load(), []);

  const startupLoader = useRef<ReturnType<typeof createStartupController> | null>(null);
  if (!startupLoader.current) {
    startupLoader.current = createStartupController(async () => {
      const [runData, settingsData, autoData] = await Promise.all([
        api.runs(), api.settings(), api.auto(),
      ]);
      return () => {
        setRuns(runData.runs);
        setRunsRead(true);
        setActiveRunId(runData.active_run_id);
        setSettings(settingsData);
        setAuto(autoData);
      };
    }, setStartup);
  }
  const retryStartup = useCallback(() => startupLoader.current!.retry(), []);
  useEffect(() => { void retryStartup(); }, [retryStartup]);
  useEffect(() => {
    unitsLoader.current!.setRun(activeRunId, loaded);
    void loadUnits();
  }, [activeRunId, loaded, loadUnits]);

  const switchRun = useCallback(async (id: string) => {
    // A phone follows the run the PC has active, which is already open.
    if (isCompanion()) {
      if (id !== activeRunId) throw new Error("A phone follows the run open on the PC. Load this one there.");
      return;
    }
    await api.activateRun(id);
    startupLoader.current!.invalidate();
    runsGate.current.invalidate();
    setActiveRunId(id);
    setLoadedRunId(id);
    unitsLoader.current!.setRun(id, true);
    void startupLoader.current!.retry();
  }, [activeRunId]);
  const acceptAuto = useCallback((value: AutoStatus) => setAuto(value), []);

  return {
    runs, runsRead, activeRunId, loaded, units, settings, auto, startup,
    retryStartup, switchRun, loadRuns, loadUnits, loadAuto,
    acceptAuto, setSettings,
  };
}
