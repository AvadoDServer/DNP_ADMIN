import React, { useState } from "react";
import { Link } from "react-router-dom";
import { connect } from "react-redux";
import { createStructuredSelector } from "reselect";
import { useHealth } from "health/HealthProvider";
import { getDnpInstalled } from "services/dnpInstalled/selectors";
import { appTitle, joinNames } from "health/rules/apps";
import { isAutoUpdateOn } from "health/rules/updates";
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
 * Whether the system apps (Dappmanager, Admin, DNS, WiFi, ...) are up to date,
 * from the same comparison with the store as the list above. The DAPPMANAGER
 * installs their updates by itself, one an hour, so one that waits is news,
 * not a problem. "Up to date" is only said when they were really compared.
 */
function SystemStatus({ dnpInstalled, updates, storePackages, sources }) {
  const cores = (dnpInstalled || []).filter(p => p && p.isCore);
  const inStore = new Set((storePackages || []).map(p => p && p.manifest && p.manifest.name));
  const waiting = cores.filter(p => updates && updates[p.name]);
  const byItself = waiting.filter(isAutoUpdateOn).map(appTitle);
  const byHand = waiting.filter(p => !isAutoUpdateOn(p)).map(appTitle);
  let text;
  if (sources && sources.updates === "loading") text = "Checking for updates…";
  else if (sources && sources.updates === "failed") text = "Can't check right now: your AVADO can't reach the AVADO store.";
  else if (!cores.some(p => inStore.has(p.name))) text = "Can't check right now. Try again in a few minutes.";
  else if (!waiting.length) text = "Your AVADO system is up to date.";
  if (text) return <p className="mb-0 text-sm text-fg-muted">{text}</p>;
  return (
    <div className="flex flex-col gap-2 text-sm text-fg-muted">
      {byItself.length > 0 && (
        <p className="mb-0">
          {byItself.length > 1 ? "Updates are" : "An update is"} ready for {joinNames(byItself)}. Your AVADO installs{" "}
          {byItself.length > 1 ? "them" : "it"} by itself, usually within a day. You don't need to do anything.
        </p>
      )}
      {byHand.length > 0 && (
        <p className="mb-0">
          Automatic updates are off for {joinNames(byHand)}. Click Update in the list above to install{" "}
          {byHand.length > 1 ? "their updates" : "its update"}.
        </p>
      )}
    </div>
  );
}

/**
 * `dnpInstalled` comes from `connect` below; `updates` / `storePackages` /
 * `sources` come straight from `useHealth()`, same as every other page that
 * reads app health (AppCard, AppPage, ...).
 */
function SystemUpdates({ dnpInstalled }) {
  const { updates, storePackages, sources } = useHealth();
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
      <Card padding="lg" data-testid="system-update">
        <SystemStatus dnpInstalled={dnpInstalled} updates={updates} storePackages={storePackages} sources={sources} />
      </Card>
    </div>
  );
}

const mapStateToProps = createStructuredSelector({
  dnpInstalled: getDnpInstalled,
});

export default connect(mapStateToProps)(SystemUpdates);
export { SystemUpdates };
