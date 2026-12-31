/**
 * A run's achievements as a picture to post (History's Achievements tab): every achievement on one card, the same
 * whatever the window's size. What it says is worked out in achievementsCard.ts.
 */
import "./achievements-picture.css";
import { useMemo, useRef, useState } from "react";
import { elementPng } from "../../exporting/snapshot";
import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { PictureActions, PicturePreview, usePicture } from "../PictureActions";
import { ACHIEVEMENT_ICON } from "./achievementIcons";
import { ACHIEVEMENTS_PICTURE_W, achievementsFilename, achievementsPicture } from "./achievementsCard";
import type { AchievementState } from "./runAchievements";
import { battleName } from "./scenarios";

interface Props {
  list: AchievementState[];
  runName?: string;
}

export function AchievementsPictureButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small" onClick={() => setOpen(true)} title="Save the run's achievements as a picture to post">
        <Icon name={CONCEPT_ICON.camera} /> Picture
      </button>
      {open && <AchievementsPictureWindow {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function AchievementsPictureWindow({ list, runName, onClose }: Props & { onClose: () => void }) {
  const facts = useMemo(() => achievementsPicture(list, (b) => battleName(b).title), [list]);
  const card = useRef<HTMLDivElement>(null);
  const picture = usePicture(async () => {
    if (!card.current) throw new Error("No card");
    return elementPng(card.current, 1);
  }, achievementsFilename(runName));
  return (
    <Modal
      open
      onClose={() => { if (!picture.working) onClose(); }}
      title="Achievements picture"
      icon={<Icon name={CONCEPT_ICON.camera} />}
      wide
      actions={<PictureActions picture={picture} />}
    >
      <PicturePreview width={ACHIEVEMENTS_PICTURE_W}>
        <div className="achievements-picture" ref={card} style={{ width: ACHIEVEMENTS_PICTURE_W }}>
          <header className="apic-head">
            <h2 className="apic-run">{runName || "Achievements"}</h2>
            <p className="apic-count">{facts.count}</p>
          </header>
          <ul className="apic-list">
            {facts.achievements.map((a) => (
              <li key={a.id} className={a.earned ? "earned" : undefined}>
                <span className="apic-mark" aria-hidden="true"><Icon name={ACHIEVEMENT_ICON[a.id] ?? CONCEPT_ICON.star} /></span>
                <div className="apic-text">
                  <b>{a.title}</b>
                  <span>{a.goal}</span>
                </div>
                {a.foot && (
                  <p className="apic-foot">
                    {a.share !== null && <span className="apic-meter" aria-hidden="true"><span style={{ width: `${a.share * 100}%` }} /></span>}
                    <span className="apic-foot-text">{a.foot}</span>
                    {a.date && <span className="apic-date">{a.date}</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <p className="apic-brand">Divine Pulse</p>
        </div>
      </PicturePreview>
    </Modal>
  );
}
