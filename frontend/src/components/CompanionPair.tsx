/**
 * On a phone that isn't paired (or no longer is): enter the code from the PC's Settings → General → Phone companion.
 * Pairing keeps a token in the phone's browser and reloads into the app.
 */
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { api } from "../api";
import { companionToken, isCompanion, onCompanionTokenChange, setCompanionToken } from "../companion";
import "./companion.css";
import "./phone-windows.css";

/** The app on the PC; on a phone, the app once paired and the pairing page until then. */
export function CompanionGate({ children }: { children: ReactNode }) {
  const token = useSyncExternalStore(onCompanionTokenChange, companionToken, () => null);
  return isCompanion() && !token ? <CompanionPair /> : <>{children}</>;
}

/** A short name for the device, for the PC's list of paired devices. */
function deviceName(agent: string = navigator.userAgent): string {
  if (/iPad/.test(agent)) return "iPad";
  if (/iPhone/.test(agent)) return "iPhone";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "Android phone" : "Android tablet";
  return "Browser";
}

export function CompanionPair() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digits = code.replace(/\D/g, "");

  const pair = async (e: FormEvent) => {
    e.preventDefault();
    if (digits.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.companionPair(digits, deviceName());
      setCompanionToken(token);
      location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="companion-pair">
      <header className="companion-pair-banner">
        <img src="/brand/home-lockup-cream.png" alt="Divine Pulse" />
      </header>
      <form className="companion-pair-sheet" onSubmit={pair}>
        <h1>Pair this device</h1>
        <p>On the PC, open Settings → General → Phone companion and choose <strong>Make a pairing code</strong>.</p>
        <label htmlFor="companion-code">Pairing code</label>
        <input id="companion-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123 456"
          value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "companion-error" : undefined} />
        {error && <p id="companion-error" className="companion-pair-error" role="alert">{error}</p>}
        <button type="submit" className="btn primary" disabled={busy || digits.length !== 6}>{busy ? "Pairing…" : "Pair"}</button>
        <p className="companion-pair-note">This device can look at your runs and battles. Changes are made on the PC.</p>
      </form>
    </main>
  );
}
