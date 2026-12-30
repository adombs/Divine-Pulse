/** Settings > eBST: how effective base stats are worked out for the run. */
import { useEffect, useState } from "react";
import { api, LABELS } from "../../api";
import { DEFAULT_CONFIG, EBST_TYPES, EbstConfig, EbstType, multiplierOf, MultiplierKey, OTHER_KEYS } from "../../ebst";
import { ToastState } from "../Toasts";
import { Segmented, Switch } from "../ui";
import { Group, Row } from "./SettingsRows";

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

/** How the eBST section open now shows a run's setup, for an Undo that comes after Settings was left and opened again. */
const ebstShown = new Map<string, (config: EbstConfig) => void>();

export function EbstSection({ runId, toasts }: { runId: string | null; toasts: ToastState }) {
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
    ebstShown.set(runId, setConfig);
    return () => { live = false; if (ebstShown.get(runId) === setConfig) ebstShown.delete(runId); };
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
              .then((back) => ebstShown.get(runId)?.(back))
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
