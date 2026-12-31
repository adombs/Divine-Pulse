import { useEffect, useState } from "react";
import { onGameAssetsChange } from "../gameAssets";
import type { SharedImport } from "./sharedImport";

/** The shared data, read again when the import changes; null until it is built. A failed build throws, for the nearest
 * error boundary to show with Try again. */
export function useSharedImport<T>(shared: SharedImport<T>): T | null {
  const [data, setData] = useState<T | null>(shared.current);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let live = true;
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      setError(null);
      shared.load().then((d) => { if (live && current === generation) setData(d); })
        .catch((e: unknown) => { if (live && current === generation) setError(e instanceof Error ? e : new Error(String(e))); });
    };
    refresh();
    const unsubscribe = onGameAssetsChange(refresh);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [shared]);
  if (error) throw error;
  return data;
}
