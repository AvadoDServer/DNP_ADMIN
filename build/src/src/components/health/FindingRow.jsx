import React, { useState } from "react";
import { Link } from "react-router-dom";
import Button from "components/ui/Button";
import FixButton, { isIpfsReset } from "./FixButton";
import SeverityIcon from "./SeverityIcon";
import useFindingAbout from "./useFindingAbout";
import { IpfsResetStatus } from "pages/system/components/IpfsReset";

// The links shown, " · " between them; null when there are none.
function joinLinks(links) {
  const shown = links.filter(Boolean);
  if (!shown.length) return null;
  return shown.map((link, i) => (
    <React.Fragment key={i}>
      {i > 0 && " · "}
      {link}
    </React.Fragment>
  ));
}

/**
 * A finding on Help and on an app's page. Home has its own list
 * (pages/dashboard/components/TodoList.jsx), the only place that can hide one:
 * these pages list hidden findings anyway.
 */
export default function FindingRow({ finding, compact = false }) {
  const [whyOpen, setWhyOpen] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const { fix } = finding;
  const about = useFindingAbout(finding);
  const { hasSteps, learnMore } = about;
  const showDetail = !compact && about.showDetail;
  const chart = compact ? null : about.chart;
  const secondary = compact ? finding.secondary : about.secondary;

  const ipfsReset = isIpfsReset(finding);
  const fixButton = <FixButton finding={finding} stepsOpen={stepsOpen} onToggleSteps={() => setStepsOpen(o => !o)} />;

  // Written steps behind a link or action fix get their own toggle (the same
  // list and state). A "steps" fix already is that toggle: never a second one.
  const stepsToggle =
    hasSteps && !(fix && fix.kind === "steps") ? (
      <Button size="sm" variant="ghost" onClick={() => setStepsOpen(o => !o)} aria-expanded={stepsOpen}>
        How to fix it
      </Button>
    ) : null;

  // "Read more" belongs to the explanation: it shows with the why text, so it
  // adds no button to the row.
  const learnMoreLink = learnMore ? (
    <a href={learnMore} target="_blank" rel="noopener noreferrer" className="font-medium text-accent hover:underline">
      Read more
    </a>
  ) : null;
  // "See the chart" is something to look at, not a fix, so it sits with the
  // explanation too, next to "Why this matters". As one more button it would
  // wrap onto an extra line on a phone (next to "Improve connectivity", for one).
  const chartLink = chart ? (
    <a href={chart} target="_blank" rel="noopener noreferrer" className="font-medium text-accent hover:underline">
      See the chart
    </a>
  ) : null;
  const aboutLinks = joinLinks([learnMoreLink, chartLink]);

  return (
    <li className="flex gap-3 py-3.5">
      <SeverityIcon severity={finding.severity} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="mb-0 break-words font-medium text-fg">{finding.title}</p>
            {!compact && finding.why && (
              <>
                <button type="button" onClick={() => setWhyOpen(o => !o)} className="mt-0.5 text-left text-sm text-fg-muted hover:text-fg" aria-expanded={whyOpen}>
                  {whyOpen ? finding.why : "Why this matters"}
                </button>
                {!whyOpen && chartLink && <span className="text-sm text-fg-muted"> · {chartLink}</span>}
                {whyOpen && aboutLinks && <p className="mb-0 mt-0.5 text-sm text-fg-muted">{aboutLinks}</p>}
              </>
            )}
            {!compact && !finding.why && aboutLinks && <p className="mb-0 mt-0.5 text-sm text-fg-muted">{aboutLinks}</p>}
            {showDetail && (
              <p className="mt-0.5 break-words text-xs text-fg-subtle">{finding.detail}</p>
            )}
          </div>
          <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
            {fixButton}
            {stepsToggle}
            {secondary && (
              <Button as={Link} to={secondary.to} size="sm" variant="ghost">{secondary.label}</Button>
            )}
          </div>
        </div>
        {ipfsReset && !compact && <IpfsResetStatus className="mt-3" />}
        {stepsOpen && hasSteps && (
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-fg-muted">
            {finding.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
      </div>
    </li>
  );
}
