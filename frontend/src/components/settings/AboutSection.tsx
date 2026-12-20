/** Settings > About: the version, the problem report and the credits. Also shown before game files are imported (GameFilesGate). */
import { CONCEPT_ICON } from "../../icons/concepts";
import { useEffect, useState } from "react";
import { About, api } from "../../api";
import { ToastState } from "../Toasts";
import { IS_LINUX, IS_MAC, PLATFORM, PLATFORM_NAME } from "../../platform";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { useReference } from "../../reference/types";
import { Sources } from "../common";
import { Group, Row } from "./SettingsRows";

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
