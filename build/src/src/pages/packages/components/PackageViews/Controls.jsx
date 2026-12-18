import { connect } from "react-redux";
import { withRouter } from "react-router-dom";
import * as action from "../../actions";
import { rootPath } from "../../data";
// UI kit
import Button from "components/ui/Button";
import Card from "components/ui/Card";
import { SectionHeader } from "../PackagePresentation";
// Confirm UI
import { confirm } from "components/ConfirmDialog";
import { shortNameCapitalized } from "utils/format";
import { toLowercase } from "utils/strings";
import confirmRemovePackage from "../confirmRemovePackage";
import confirmRestartPackage from "../confirmRestartPackage";
import confirmResetPackage from "../confirmResetPackage";
import confirmResetBeaconData from "../confirmResetBeaconData";
import confirmStopPackage from "../confirmStopPackage";
import { createStructuredSelector } from "reselect";
import { getDnpInstalled } from "services/dnpInstalled/selectors";
import { getClient, canResetBeaconData, ROLES } from "health/clients";
import { appTitle } from "health/rules/apps";

function PackageControls({
  dnp,
  togglePackage,
  restartPackage,
  restartPackageVolumes,
  resyncPackage,
  resetBeaconData,
  removePackage,
  packages = [],
  showToggle = true,
  showRestart = true,
  showResync = false,
  showReset = true,
  showRemove = true,
  isCore = false,
  history,
}) {
  function confirmResyncPackage(id) {
    confirm({
      title: `Resync ${shortNameCapitalized(id)}`,
      text: `This will delete the blockchain/chain data for this package and resync from scratch. Validator keys and configuration will be preserved. This action cannot be undone.`,
      label: "Resync chain data",
      onClick: () => resyncPackage(id),
    });
  }

  const state = toLowercase(dnp.state); // toLowercase always returns a string
  const running = state === "running";

  let actions = [];
  // Pausing stops a running container immediately — for a core (system)
  // service that's never appropriate here (manage it from System instead),
  // and for anything else it needs a confirmation first, same as the app
  // page header's Stop action. Starting isn't destructive, so it stays a
  // single click and stays available even for a core app.
  showToggle &&
    !(isCore && running) &&
    actions.push({
      name: running ? "Pause" : state === "exited" || state === "created" ? "Start" : "Toggle",
      text: "Toggle the state of the package from running to paused",
      action: () =>
        running ? confirmStopPackage(dnp.name, togglePackage, appTitle(dnp)) : togglePackage(dnp.name),
      availableForCore: false,
      type: "secondary",
    });
  showRestart &&
    actions.push({
      name: "Restart",
      text: "Restarting a package will interrupt the service during 1-10s but preserve its data",
      action: () => confirmRestartPackage(dnp.name, restartPackage),
      availableForCore: true,
      type: "secondary",
    });
  // Only for consensus clients, and only when the installed DAPPMANAGER has
  // resetBeaconData (10.0.50 and newer).
  getClient(dnp.name)?.canResetBeacon &&
    canResetBeaconData(packages) &&
    actions.push({
      name: "Free up space",
      text: "Deletes only the chain data and downloads a recent checkpoint. Validator keys, slashing protection and settings stay.",
      action: () => confirmResetBeaconData(dnp, resetBeaconData),
      availableForCore: false,
      type: "warning",
    });
  showResync &&
    actions.push({
      name: "Resync",
      text: "Resyncs the blockchain data from scratch while preserving validator keys and configuration.",
      action: () => confirmResyncPackage(dnp.name),
      availableForCore: true,
      type: "warning",
    });
  showReset &&
    actions.push({
      name: "Reset",
      text: `Resets this package to its factory settings (all package data will be lost).`,
      action: () =>
        confirmResetPackage(dnp.name, restartPackageVolumes, {
          consensus: getClient(dnp.name)?.role === ROLES.CONSENSUS,
          title: appTitle(dnp),
        }),
      availableForCore: true,
      type: "danger",
    });
  showRemove &&
    actions.push({
      name: "Remove ",
      text: "Deletes a package permanently.",
      // Back to the package list once it is gone; its own page no longer exists
      action: () =>
        confirmRemovePackage(dnp.name, (id, deleteVolumes) =>
          Promise.resolve(removePackage(id, deleteVolumes)).then(
            () => history && history.push(rootPath),
            () => {} // the toast already reported the error
          )
        ),
      availableForCore: false,
      type: "danger",
    });

  // Map the legacy action "type" onto design-system Button variants.
  const VARIANT = {
    secondary: "secondary",
    warning: "outline",
    danger: "danger",
  };

  return (
    <section>
      <SectionHeader title="Controls" first />
      <Card padding="none">
        <ul className="divide-y divide-border">
          {actions.map(({ name, text, type, action }) => (
            <li
              key={name}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="font-semibold text-fg">{name.trim()}</div>
                <p className="mt-0.5 text-sm text-fg-muted">{text}</p>
              </div>
              <Button
                variant={VARIANT[type] || "secondary"}
                size="sm"
                onClick={action}
                className="flex-shrink-0 sm:min-w-[7rem]"
              >
                {name.trim()}
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

const mapStateToProps = createStructuredSelector({ packages: getDnpInstalled });

const mapDispatchToProps = {
  togglePackage: action.togglePackage,
  restartPackage: action.restartPackage,
  restartPackageVolumes: action.restartPackageVolumes,
  resyncPackage: action.resyncPackage,
  resetBeaconData: action.resetBeaconData,
  removePackage: action.removePackage,
};

export default withRouter(
  connect(mapStateToProps, mapDispatchToProps)(PackageControls)
);
export { PackageControls };
