import { getClient } from "health/clients";
import { joinNames } from "./apps";

/**
 * The next Ethereum upgrade that every client needs an update for
 * (Glamsterdam), as decided in eth-clients/mainnet: epoch 505600 is 26 January
 * 2027, 14:40:23 UTC. The only place with the date.
 */
export const UPGRADE = {
  network: "mainnet",
  chainId: 1,
  epoch: 505600,
  time: 1800974423, // the same moment in seconds
  day: "26 January",
  // The updates should be in the store by then. Before that, one that is
  // missing is no news.
  noticeFrom: Date.UTC(2027, 0, 12),
};

/**
 * True only when the client itself said that it does not know the upgrade, or
 * has an earlier date for it. No answer, or one that makes no sense, is never
 * "too old".
 */
function saysTooOld(forks) {
  if (!forks || forks.chainId !== UPGRADE.chainId) return false;
  if (forks.gloasEpoch === null) return true;
  return forks.gloasEpoch < UPGRADE.epoch || (Number.isFinite(forks.lastForkTime) && forks.lastForkTime < UPGRADE.time);
}

const clientsOf = diagnostics => ((diagnostics && diagnostics.clients) || []).filter(Boolean);

// The installed and running apps whose client says it is too old
function tooOldApps({ diagnostics, packages }) {
  return clientsOf(diagnostics)
    .filter(c => c.network === UPGRADE.network && c.api && c.api.reachable && saysTooOld(c.forks))
    .filter(c => {
      const pkg = (packages || []).find(p => p && p.name === c.id);
      const seen = ((diagnostics && diagnostics.containers) || []).find(x => x && x.id === c.id);
      // The app was just updated: this answer is from the version before
      const before = pkg && seen && seen.version && pkg.version && seen.version !== pkg.version;
      return pkg && pkg.running !== false && !before && getClient(c.id);
    })
    .map(c => ({ name: c.id, label: getClient(c.id).label }));
}

/**
 * A client that is too old for the next network upgrade, as the client itself
 * says it (DAPPMANAGER 10.0.72 getDiagnostics, `forks` of each client): its
 * version alone would need a list here that is always out of date. One
 * finding for all clients of the box.
 */
export function networkUpgrade(snapshot) {
  const { updates, storePackages, now } = snapshot;
  const old = tooOldApps(snapshot);
  if (!old.length) return null;

  const names = list => joinNames(list.map(a => a.label));
  const several = list => list.length > 1;
  const ready = old.filter(a => updates && updates[a.name]);
  // Only an app the store has gets an update some day
  const inStore = new Set((storePackages || []).map(p => p && p.manifest && p.manifest.name));
  const coming = old.filter(a => !ready.includes(a) && inStore.has(a.name));
  const onItsWay = list =>
    `The update${several(list) ? "s" : ""} for ${names(list)} ${several(list) ? "are" : "is"} still on ${several(list) ? "their" : "its"} way and will show up here. Keep your AVADO switched on and connected to the internet.`;
  const appId = list => (several(list) ? {} : { appId: list[0].name });
  const common = { topic: "updates", fix: { kind: "link", to: "/system/updates", label: "Review updates" } };

  if (now >= UPGRADE.time * 1000) {
    return {
      ...common,
      ...appId(old),
      id: "network-upgrade-missed",
      severity: "critical",
      title: `Your AVADO earns nothing until ${names(old)} ${several(old) ? "are" : "is"} updated`,
      why: [
        `Ethereum was upgraded on ${UPGRADE.day}. The version of ${names(old)} on your AVADO does not know the new rules, so it no longer follows Ethereum and your validators miss their rewards.`,
        ready.length && `Install the update${several(ready) ? "s" : ""} now. Your AVADO then catches up by itself.`,
        coming.length && onItsWay(coming),
      ].filter(Boolean).join(" "),
    };
  }
  if (ready.length) {
    return {
      ...common,
      ...appId(ready),
      id: "network-upgrade",
      severity: "warning",
      title: `Update ${names(ready)} before ${UPGRADE.day}`,
      why: [
        `Ethereum gets a big upgrade on ${UPGRADE.day}. The version of ${names(ready)} on your AVADO is not ready for it and would stop earning that day.`,
        "Install the update that is waiting. If one more is needed later, you will see it here.",
        coming.length && now >= UPGRADE.noticeFrom && onItsWay(coming),
      ].filter(Boolean).join(" "),
    };
  }
  if (!coming.length || now < UPGRADE.noticeFrom) return null;
  return {
    ...common,
    ...appId(coming),
    id: "network-upgrade-soon",
    severity: "info",
    title: `${several(coming) ? "Updates" : "An update"} for ${names(coming)} ${several(coming) ? "are" : "is"} coming before ${UPGRADE.day}`,
    why: `Ethereum gets a big upgrade on ${UPGRADE.day}, and ${names(coming)} ${several(coming) ? "need updates" : "needs an update"} for it. You don't need to do anything now. ${onItsWay(coming)}`,
    fix: null,
  };
}
// Older DAPPMANAGERs don't ask the clients: not a check that passed
networkUpgrade.needs = ({ diagnostics }) => clientsOf(diagnostics).some(c => c.forks);
