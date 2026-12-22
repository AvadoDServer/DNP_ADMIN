import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import Button from "components/ui/Button";
import { runFixAction } from "health/fixActions";
import { useHealth } from "health/HealthProvider";
import { IpfsResetButton } from "pages/system/components/IpfsReset";

const ACTION_TIMEOUT_MS = 15000;

// Reset IPFS storage: its own button and progress (pages/system/ipfsResetApi),
// the same as on System > Storage.
export const isIpfsReset = ({ fix }) => Boolean(fix && fix.kind === "action" && fix.action === "resetIpfsData");

/**
 * The one button that fixes a finding (`finding.fix`): a link, an action on
 * the box, or a toggle for the written steps. Nothing when it has no fix.
 *
 * @param {string} variant overrides the look, for a list where only the first
 *   entry has the primary button
 * @param {string} about what it acts on, for a screen reader, where several
 *   buttons with the same label follow each other
 */
export default function FixButton({ finding, variant, about, stepsOpen, onToggleSteps }) {
  const { fix } = finding;
  const [starting, setStarting] = useState(false);
  const dispatch = useDispatch();
  const { packages } = useHealth();

  useEffect(() => {
    if (!starting) return undefined;
    const timer = setTimeout(() => setStarting(false), ACTION_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [starting]);

  const handleAction = () => {
    // resetBeaconData opens a confirm and its toast carries the progress.
    if (fix.action !== "resetBeaconData") setStarting(true);
    runFixAction(finding, dispatch, packages);
  };

  if (!fix) return null;
  const named = label => (about ? { "aria-label": `${label}: ${about}` } : {});
  if (isIpfsReset(finding)) return <IpfsResetButton origin="finding" variant={variant || "primary"} size="sm" />;
  if (fix.kind === "link")
    return (
      <Button as={Link} to={fix.to} size="sm" variant={variant || (finding.severity === "info" ? "secondary" : "primary")} {...named(fix.label)}>
        {fix.label}
      </Button>
    );
  if (fix.kind === "action")
    return (
      <Button size="sm" variant={variant || "primary"} onClick={handleAction} disabled={starting} {...named(starting ? "Starting…" : fix.label)}>
        {starting ? "Starting…" : fix.label}
      </Button>
    );
  if (fix.kind === "steps")
    return (
      <Button size="sm" variant="secondary" onClick={onToggleSteps} aria-expanded={stepsOpen}>
        {fix.label}
      </Button>
    );
  return null;
}
