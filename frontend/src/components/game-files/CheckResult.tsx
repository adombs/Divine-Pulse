import { CONCEPT_ICON } from "../../icons/concepts";
import { Icon } from "../Icon";
import { checkLine, moreFindings, partNote, type CheckedFiles } from "./contents";

/** What Check files found: one line, then each part with something found, opening to its files. */
export function CheckResult({ result }: { result: CheckedFiles }) {
  const parts = result.parts ?? [];
  // A check that couldn't run names no parts, only why.
  const loose = parts.length ? [] : [...result.errors, ...result.warnings];
  return (
    <div className="game-files-check" role="status">
      <p className={result.ok ? "ok" : "failed"}><Icon name={result.ok ? CONCEPT_ICON.done : CONCEPT_ICON.warning} /><span>{checkLine(result)}</span></p>
      {loose.length > 0 && <ul className="game-files-findings">{loose.map((item) => <li key={item}>{item}</li>)}</ul>}
      {parts.map((part) => (
        <details key={part.id}>
          <summary><strong>{part.name}</strong> <span className={part.errors ? "failed" : "hint"}>{partNote(part)}</span></summary>
          <ul className="game-files-findings">
            {part.items.map((item) => <li key={item}>{item}</li>)}
            {moreFindings(part) && <li>{moreFindings(part)}</li>}
          </ul>
        </details>
      ))}
    </div>
  );
}
