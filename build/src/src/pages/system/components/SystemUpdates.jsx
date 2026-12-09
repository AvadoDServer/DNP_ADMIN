import React, { useState } from "react";
import { Link } from "react-router-dom";
import { connect } from "react-redux";
import { createStructuredSelector } from "reselect";
import { useHealth } from "health/HealthProvider";
import { getDnpInstalled } from "services/dnpInstalled/selectors";
import { getCoreUpdateAvailable, getCoreDeps } from "services/coreUpdate/selectors";
import { appTitle } from "health/rules/apps";
import api from "API/rpcMethods";
import { getSession } from "API/start";
import { planUpdateAll, runUpdateAll, ADMIN, DAPPMANAGER } from "pages/system/updateAll";
// UI kit
import Card from "components/ui/Card";
import Button from "components/ui/Button";
import AppAvatar from "components/ui/AppAvatar";
import { SectionHeader } from "components/ui/PageHeader";

const STATE_LABEL = {
  waiting: "Waiting",
  updating: "Updating…",
  reconnecting: "Reconnecting…",
  done: "Updated",
  failed: "Failed",
};

function AppUpdateRow({ pkg, update, state }) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 items-center gap-3">
        <AppAvatar pkg={pkg} size={36} />
        <div className="min-w-0">
          <div className="break-words font-medium text-fg">{appTitle(pkg)}</div>
          <div className="font-mono text-xs text-fg-subtle">
            {update.from} → {update.to}
          </div>
        </div>
      </div>
      {state ? (
        <span className="flex-shrink-0 text-sm text-fg-muted sm:min-w-[8rem] sm:text-right">{STATE_LABEL[state]}</span>
      ) : (
        <Button as={Link} to={`/installer/${pkg.name}`} size="sm" className="flex-shrink-0 sm:min-w-[8rem]">
          Update
        </Button>
      )}
    </li>
  );
}

/**
 * `dnpInstalled` / `coreUpdateAvailable` / `coreDeps` come from `connect`
 * below; `updates` / `sources` come straight from `useHealth()`, same as
 * every other page that reads app health (AppCard, AppPage, ...).
 */
function SystemUpdates({ dnpInstalled, coreUpdateAvailable, coreDeps }) {
  const { updates, sources } = useHealth();
  const rows = Object.entries(updates || {}).map(([name, update]) => ({
    pkg: (dnpInstalled || []).find(p => p.name === name) || { name },
    update,
  }));
  // If nodeid never arrives, HealthProvider itself gives up on it after ~20s
  // and sets sources.updates to "failed", so this never spins forever — it
  // falls into the same "can't reach the store" message below instead.
  const failedToCheck = sources && sources.updates === "failed";
  const checking = sources && sources.updates === "loading";

  // Update all: one app at a time (pages/system/updateAll.js)
  const [run, setRun] = useState(null); // { states: {name: state}, message, running }
  const titleOf = name => appTitle((dnpInstalled || []).find(p => p.name === name) || { name });
  const updateAll = async () => {
    const plan = planUpdateAll(updates, dnpInstalled);
    const states = Object.fromEntries(plan.names.map(n => [n, "waiting"]));
    setRun({ states, running: true, message: null });
    const res = await runUpdateAll({
      names: plan.names,
      updates,
      // By store hash, like the auto-updater: a name alone needs an Ethereum
      // node to resolve ("Can't connect to my.ethchain…")
      install: name => api.installPackage({ id: updates[name].hash ? `${name}@${updates[name].hash}` : name }),
      listInstalled: () => api.listPackages(),
      isOpen: () => Boolean(getSession() && getSession().isOpen),
      onProgress: ({ name, index, state }) => {
        states[name] = state;
        const message =
          state === "updating" ? `Updating ${titleOf(name)} (${index + 1} of ${plan.names.length})…`
          : state === "reconnecting" ? `${titleOf(name)} is restarting; reconnecting to your AVADO…`
          : null;
        setRun(r => ({ ...r, states: { ...states }, message: message || r.message }));
      },
    });
    let message;
    if (!res.ok) message = `Couldn't update ${titleOf(res.name)}: ${res.error}`;
    else if (plan.dappmanagerOnly) message = "The Dappmanager is updated. Click Update all again to update the other apps.";
    else message = "All apps are updated.";
    const reload = res.ok && plan.names.some(n => n === ADMIN || n === DAPPMANAGER);
    if (reload) {
      message += " Reloading the dashboard…";
      setTimeout(() => window.location.reload(), 3000);
    }
    setRun({ states: { ...states }, running: false, message });
  };

  return (
    <div className="animate-fade-in">
      <SectionHeader title="App updates" count={rows.length} first />
      <Card padding="none">
        {checking ? (
          <p className="p-4 text-sm text-fg-muted">Checking for updates…</p>
        ) : failedToCheck ? (
          <p className="p-4 text-sm text-fg-muted">
            Can't check for updates right now: your AVADO can't reach the AVADO store.
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-fg-muted">All apps are up to date.</p>
        ) : (
          <>
            <div className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="mb-0 text-sm text-fg-muted" role="status">
                {run && run.message
                  ? run.message
                  : "Updates one app at a time. Each app restarts while it updates; the dashboard or remote access can disconnect for a minute and reconnect by itself."}
              </p>
              <Button
                variant="primary"
                size="sm"
                className="flex-shrink-0 sm:min-w-[8rem]"
                onClick={updateAll}
                disabled={Boolean(run && run.running)}
              >
                Update all
              </Button>
            </div>
            <ul className="divide-y divide-border">
              {rows.map(({ pkg, update }) => (
                <AppUpdateRow key={pkg.name} pkg={pkg} update={update} state={run && run.states[pkg.name]} />
              ))}
            </ul>
          </>
        )}
      </Card>

      <SectionHeader title="System update" />
      <Card padding="lg">
        {coreUpdateAvailable ? (
          <div className="flex flex-col gap-4">
            <ul className="flex flex-col gap-1.5">
              {(coreDeps || []).map(dep => (
                <li
                  key={dep.name}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-sm text-fg-muted"
                >
                  <span className="min-w-0 break-words font-medium text-fg">
                    {appTitle({ name: dep.name, manifest: dep.manifest })}
                  </span>
                  <span className="font-mono text-xs">
                    {dep.from} → {dep.to}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <Button as={Link} to="/system/update" variant="primary" size="sm" className="flex-shrink-0">
                Update system
              </Button>
              <p className="mb-0 text-sm text-fg-muted">
                Keep your AVADO powered on during the update. It takes a few minutes.
              </p>
            </div>
          </div>
        ) : (
          <p className="mb-0 text-sm text-fg-muted">Your AVADO system is up to date.</p>
        )}
      </Card>
    </div>
  );
}

const mapStateToProps = createStructuredSelector({
  dnpInstalled: getDnpInstalled,
  coreUpdateAvailable: getCoreUpdateAvailable,
  coreDeps: getCoreDeps,
});

export default connect(mapStateToProps)(SystemUpdates);
export { SystemUpdates };
