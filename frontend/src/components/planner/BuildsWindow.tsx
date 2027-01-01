/**
 * The Planner's Builds window: save the open plan under a name, and give a saved one to the unit whose plan is open.
 * Each build says what this unit can't take of it before it is used (builds.ts).
 */
import { useEffect, useState, type FormEvent } from "react";
import type { Unit, UnitPlan } from "../../api";
import { tidyAbility } from "../../appearance";
import { buildNamed, buildPlan, buildSummary, fitBuild, nothingToKeep, type Build } from "../../builds";
import { buildsApi } from "../../buildsApi";
import { CONCEPT_ICON } from "../../icons/concepts";
import { classCandidate, learnedAbilities, learnedArts } from "../../planProgress";
import { characterKeyOfUnit } from "../../portraits";
import { useReference } from "../../reference/types";
import { Icon, IconButton } from "../Icon";
import { Modal } from "../Modal";
import type { ToastState } from "../Toasts";
import "./builds.css";

const NAME_MAX = 60;

export function BuildsWindow({ open, onClose, unit, plan, onUse, toasts }: {
  open: boolean;
  onClose: () => void;
  unit: Unit;
  /** The plan as it is now, to save. */
  plan: UnitPlan | null;
  onUse: (build: Build, plan: UnitPlan) => void;
  toasts: ToastState;
}) {
  const data = useReference();
  const [builds, setBuilds] = useState<Build[] | null>(null);
  const [failed, setFailed] = useState("");
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [working, setWorking] = useState(false);
  const load = () => buildsApi.list().then((list) => { setBuilds(list); setFailed(""); }, (e: Error) => setFailed(e.message));
  useEffect(() => {
    if (!open) return;
    setName("");
    setRenaming(null);
    void load();
  }, [open]);

  /** One change to the shelf, then the shelf as it is now. */
  const change = async (what: () => Promise<unknown>, title: string): Promise<boolean> => {
    setWorking(true);
    try {
      await what();
      await load();
      return true;
    } catch (e) {
      toasts.push({ kind: "error", title, body: (e as Error).message });
      return false;
    } finally {
      setWorking(false);
    }
  };
  const same = buildNamed(builds ?? [], name);
  const empty = !plan || nothingToKeep(plan);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const as = name.trim();
    if (!plan || empty || !as || working) return;
    const kept = buildPlan(plan);
    if (await change(() => (same ? buildsApi.set({ id: same.id, name: as, plan: kept }) : buildsApi.add(as, kept)), "Couldn't save the build")) {
      setName("");
      toasts.push({
        kind: "ok",
        title: same ? `Replaced the build ${as}` : `Saved the build ${as}`,
        ...(same ? { ttl: 9000, action: { label: "Undo", run: () => void change(() => buildsApi.set(same), `Couldn't bring back ${same.name}`) } } : {}),
      });
    }
  };
  const rename = async (e: FormEvent, build: Build) => {
    e.preventDefault();
    const as = renaming?.name.trim();
    if (!as || as === build.name) { setRenaming(null); return; }
    if (await change(() => buildsApi.set({ ...build, name: as }), "Couldn't rename the build")) setRenaming(null);
  };
  const remove = async (build: Build) => {
    if (!await change(() => buildsApi.remove(build.id), "Couldn't delete the build")) return;
    toasts.push({
      kind: "ok",
      title: `Deleted the build ${build.name}`,
      ttl: 9000,
      action: { label: "Undo", run: () => void change(() => buildsApi.set(build), `Couldn't bring back ${build.name}`) },
    });
  };

  const key = characterKeyOfUnit(unit);
  const character = data?.characters.find((c) => c.key === key);
  const who = { candidate: classCandidate(unit, key, character), character, has: new Set([...learnedArts(unit), ...learnedAbilities(unit, tidyAbility)]) };

  return (
    <Modal open={open} onClose={onClose} title="Builds" icon={<Icon name={CONCEPT_ICON.plan} />} className="builds">
      <form className="builds-save" onSubmit={(e) => void save(e)}>
        <label htmlFor="build-name">Save {unit.name}’s plan as a build</label>
        <div>
          <input id="build-name" value={name} maxLength={NAME_MAX} placeholder="Name" autoComplete="off" disabled={empty} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn primary" disabled={empty || !name.trim() || working || !builds}>{same ? "Replace" : "Save"}</button>
        </div>
        <p className="muted">{empty ? "This plan has nothing to save yet." : "Supports and notes stay with the unit."}</p>
      </form>
      {failed ? <p role="alert">Couldn’t load the builds: {failed} <button type="button" className="btn small" onClick={() => void load()}>Try again</button></p>
        : !builds ? <p className="muted">Loading builds…</p>
        : !builds.length ? <p className="muted builds-none">No builds yet.</p> : (
          <ul className="builds-list">
            {builds.map((build) => {
              const fit = fitBuild(build, who, data, tidyAbility);
              const { path, rest } = buildSummary(build.plan);
              const editing = renaming?.id === build.id;
              return (
                <li key={build.id}>
                  <div className="build-text">
                    {editing ? (
                      <form onSubmit={(e) => void rename(e, build)}>
                        <input autoFocus aria-label={`New name for ${build.name}`} value={renaming.name} maxLength={NAME_MAX}
                          onChange={(e) => setRenaming({ id: build.id, name: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setRenaming(null); } }} />
                        <button type="submit" className="btn small" disabled={!renaming.name.trim() || working}>Rename</button>
                      </form>
                    ) : <strong>{build.name}</strong>}
                    {path && <span>{path}</span>}
                    {rest && <span className="muted">{rest}</span>}
                    {fit.left.length > 0 && <span className="build-left"><Icon name={CONCEPT_ICON.warning} /> {unit.name} can’t have {fit.left.join(", ")}</span>}
                  </div>
                  <span className="build-actions">
                    <button type="button" className="btn small" aria-label={`Use ${build.name}`} disabled={working || nothingToKeep(fit.plan)} onClick={() => onUse(build, fit.plan)}>Use</button>
                    <IconButton icon={CONCEPT_ICON.edit} label={`Rename ${build.name}`} disabled={working} onClick={() => setRenaming({ id: build.id, name: build.name })} />
                    <IconButton icon={CONCEPT_ICON.delete} label={`Delete ${build.name}`} disabled={working} onClick={() => void remove(build)} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
    </Modal>
  );
}
