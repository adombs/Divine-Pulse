/** The line a Roster window shows when the run's battles couldn't be read, with Try again (runBattles.ts). */
export function BattlesReadError({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="notice" role="alert">
      The run's battles could not be read. <button type="button" className="btn small" onClick={onRetry}>Try again</button>
    </p>
  );
}
