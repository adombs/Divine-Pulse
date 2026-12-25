/** Settings → General → Phone companion, below its switch: where to open it on a phone, a pairing code, and the paired
 * devices with Unpair. The switch itself is saved with the rest of the page (SettingsPage.tsx). */
import { useCallback, useEffect, useState } from "react";
import { api, type CompanionStatus } from "../../api";
import { Row } from "./SettingsRows";
import "../companion.css";

export function CompanionDetails({ saved }: { saved: boolean }) {
  const [status, setStatus] = useState<CompanionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; until: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(() => {
    api.companion().then((s) => { setStatus(s); setError(null); }, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load, saved]);
  // The code's countdown, and the device list again once it runs out (a phone may have paired with it).
  useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= code.until) { setCode(null); load(); }
    }, 1000);
    return () => clearInterval(timer);
  }, [code, load]);

  const makeCode = async () => {
    try {
      const made = await api.companionCode();
      setCode({ code: made.code, until: Date.now() + made.seconds * 1000 });
      setNow(Date.now());
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const unpair = async (id: string) => {
    try {
      await api.companionUnpair(id);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!status) return error ? <Row label="Phone"><span className="set-hint" role="alert">{error}</span></Row> : null;
  if (!status.enabled) return null;
  const left = code ? Math.max(0, Math.ceil((code.until - now) / 1000)) : 0;
  return (
    <>
      <Row label="Open on your phone" hint={status.listening
        ? "On the same Wi-Fi, open this address in the phone's browser, then enter a pairing code. Add to Home Screen in the browser's menu gives it its own icon, full screen where the phone allows it. An iPhone may ask to pair once more there."
        : status.error ?? "Restart Divine Pulse to start listening on your network. Windows may ask to allow it: allow private networks only."}>
        {status.address ? <code className="companion-address">{status.address}</code> : <span className="set-hint">Not listening yet</span>}
      </Row>
      {status.listening && (
        <Row label="Pair a phone" hint="The code works once, for two minutes. A phone that pairs can look at your runs and battles, but changes stay on this PC.">
          {code
            ? <span className="companion-code" aria-live="polite"><strong>{code.code.slice(0, 3)} {code.code.slice(3)}</strong> <span className="set-hint">{left} s</span></span>
            : <button type="button" className="btn small" onClick={() => void makeCode()}>Make a pairing code</button>}
        </Row>
      )}
      {status.devices.length > 0 && (
        <Row label="Paired devices" wide>
          <ul className="companion-devices">
            {status.devices.map((d) => (
              <li key={d.id}>
                <span>{d.name}</span> <span className="set-hint">paired {d.paired}</span>
                <button type="button" className="btn small" onClick={() => void unpair(d.id)}>Unpair</button>
              </li>
            ))}
          </ul>
        </Row>
      )}
      {error && <Row label=""><span className="set-error" role="alert">{error}</span></Row>}
    </>
  );
}
