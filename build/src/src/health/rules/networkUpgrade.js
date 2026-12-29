import { getClient, ROLES, versionBefore } from "health/clients";
import { joinNames } from "./apps";

/**
 * The next Ethereum upgrade that every client needs an update for
 * (Glamsterdam), as decided in eth-clients/mainnet: epoch 505600 is 26 January
 * 2027, 14:40:23 UTC. The only place with the dates.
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
 * An earlier date for the consensus clients only (EIP-8560): 7 January 2027,
 * 06:27:35 UTC. A client's API does not say whether it has this rule, but
 * every release AVADO ships with the date of UPGRADE has it too (Teku 26.12.1,
 * Nimbus 26.12.1, Prysm 7.5.0), and none without that date does.
 */
export const EARLIER = {
  epoch: 501248,
  time: 1799303255,
  day: "7 January",
};

// Prysm's validator app does not follow the chain, so it can't be asked: the
// first package version with Prysm 7.5.0.
const VALIDATOR_APP_SINCE = { "eth2validator.avado.dnp.dappnode.eth": "0.0.88" };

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

// The app was just updated: the client's answer is from the version before
function answerIsOld(pkg, diagnostics) {
  const seen = ((diagnostics && diagnostics.containers) || []).find(x => x && x.id === pkg.name);
  return Boolean(seen && seen.version && pkg.version && seen.version !== pkg.version);
}

// What the client of an installed app says about its forks, or null
function forksOf(pkg, diagnostics) {
  const c = clientsOf(diagnostics).find(x => x.id === pkg.name);
  return c && c.network === UPGRADE.network && c.api && c.api.reachable && !answerIsOld(pkg, diagnostics) ? c.forks || null : null;
}

const runningClients = packages =>
  (packages || [])
    .filter(p => p && p.running !== false)
    .map(pkg => ({ pkg, client: getClient(pkg.name) }))
    .filter(({ client }) => client && client.network === UPGRADE.network && (client.role === ROLES.EXECUTION || client.role === ROLES.CONSENSUS));

// The installed and running apps that are too old. `early`: EARLIER counts for it
function tooOldApps({ diagnostics, packages }) {
  return runningClients(packages)
    .filter(({ pkg }) => saysTooOld(forksOf(pkg, diagnostics)) || (VALIDATOR_APP_SINCE[pkg.name] && versionBefore(pkg.version, VALIDATOR_APP_SINCE[pkg.name])))
    .map(({ pkg, client }) => ({
      name: pkg.name,
      label: VALIDATOR_APP_SINCE[pkg.name] ? `${client.label} validator` : client.label,
      early: client.role === ROLES.CONSENSUS,
    }));
}

const labels = list => joinNames(list.map(a => a.label));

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

  const names = labels;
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
  const late = now >= EARLIER.time * 1000 ? ready.filter(a => a.early) : [];
  if (late.length) {
    return {
      ...common,
      ...appId(ready),
      id: "network-upgrade-late",
      severity: "critical",
      title: `Update ${names(ready)} now`,
      why: [
        `Ethereum changed one of its rules on ${EARLIER.day}. The version of ${names(late)} on your AVADO does not know it and can lose its place in the network, so your validators could miss their rewards.`,
        `Install the update${several(ready) ? "s" : ""} now. ${several(ready) ? "They are" : "It is"} also needed for the big upgrade on ${UPGRADE.day}.`,
        coming.length && now >= UPGRADE.noticeFrom && onItsWay(coming),
      ].filter(Boolean).join(" "),
    };
  }
  if (ready.length) {
    const early = ready.filter(a => a.early);
    return {
      ...common,
      ...appId(ready),
      id: "network-upgrade",
      severity: "warning",
      // One click updates them all, so one date: the first one
      title: `Update ${names(ready)} before ${early.length ? EARLIER.day : UPGRADE.day}`,
      why: [
        early.length
          ? `Ethereum changes one of its rules on ${EARLIER.day} and gets a big upgrade on ${UPGRADE.day}. The version of ${names(ready)} on your AVADO is not ready, so your validators could miss their rewards.`
          : `Ethereum gets a big upgrade on ${UPGRADE.day}. The version of ${names(ready)} on your AVADO is not ready for it and would stop earning that day.`,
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

// How long Home still says that the upgrade went well
const DONE_FOR = 7 * 24 * 3600 * 1000;

/**
 * Is this box ready for both dates? For the line in Home's Ethereum card.
 *
 * "ready" only when every running client said so itself, and there is an
 * execution and a consensus client. Null when that is not known (a client is
 * starting, an older DAPPMANAGER), without a staking pair, and once the
 * upgrade is history.
 *
 * @returns {{ state: "ready"|"waiting"|"update", text: string, action?: string } | null}
 *   "waiting": nothing to do, the update is not in the store yet;
 *   "update": `action` names the apps to update
 */
export function upgradeReadiness({ diagnostics, packages, updates, storePackages, now }) {
  const running = runningClients(packages);
  const has = role => running.some(({ client }) => client.role === role && (client.role === ROLES.EXECUTION || client.followsChain));
  if (!has(ROLES.EXECUTION) || !has(ROLES.CONSENSUS)) return null;

  const upgraded = now >= UPGRADE.time * 1000;
  const changed = now >= EARLIER.time * 1000;
  const old = tooOldApps({ diagnostics, packages });
  const early = old.some(a => a.early);
  if (old.length) {
    const waiting = old.filter(a => updates && updates[a.name]);
    const action = waiting.length ? { action: `Update ${labels(waiting)}` } : {};
    if (upgraded) return { state: "update", text: `Missed the upgrade on ${UPGRADE.day}`, ...action };
    if (early && changed) return { state: "update", text: `Missed the change on ${EARLIER.day}`, ...action };
    if (waiting.length) return { state: "update", text: `Not ready for ${early ? EARLIER.day : UPGRADE.day}`, ...action };
    const inStore = new Set((storePackages || []).map(p => p && p.manifest && p.manifest.name));
    if (early || !old.every(a => inStore.has(a.name))) return { state: "waiting", text: `${labels(old)} ${old.length > 1 ? "are" : "is"} not ready for ${early ? EARLIER.day : UPGRADE.day} yet` };
  }

  const known = running.every(({ pkg, client }) => {
    if (VALIDATOR_APP_SINCE[pkg.name]) return true;
    const forks = forksOf(pkg, diagnostics);
    const date = forks && (client.role === ROLES.EXECUTION ? forks.lastForkTime : forks.gloasEpoch);
    return Boolean(forks && forks.chainId === UPGRADE.chainId && (Number.isFinite(date) || saysTooOld(forks)));
  });
  if (!known) return null;
  if (old.length) {
    const update = `the ${labels(old)} update for ${UPGRADE.day} is still to come`;
    return { state: "waiting", text: changed ? update[0].toUpperCase() + update.slice(1) : `Ready for ${EARLIER.day}, ${update}` };
  }
  if (now >= UPGRADE.time * 1000 + DONE_FOR) return null;
  if (upgraded) return { state: "ready", text: "Runs Ethereum's January upgrade" };
  return { state: "ready", text: changed ? `Ready for Ethereum's upgrade on ${UPGRADE.day}` : "Ready for Ethereum's January upgrades" };
}
