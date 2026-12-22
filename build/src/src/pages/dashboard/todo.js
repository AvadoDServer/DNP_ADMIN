import { getClient, NETWORKS } from "health/clients";
import { appTitle, joinNames } from "health/rules/apps";

const STOPPED = "app-stopped:";
// An app whose keys may already run in another app ("Open the app" instead of
// "Start it", health/rules/apps.js) keeps its own entry and its own warning.
const isStopped = f => String(f.id).startsWith(STOPPED);
const canJoin = f => isStopped(f) && !(f.fix && f.fix.kind === "link");

/** An app's name on Home: the short one of a staking client ("Prysm beacon chain"), else its title. */
export function shortTitle(pkg) {
  const client = getClient(pkg && pkg.name);
  if (!client) return appTitle(pkg);
  // Prysm comes as two apps; the client table calls this one just "Prysm"
  return client.holdsKeys && !client.followsChain ? `${client.label} validator` : client.label;
}

/**
 * Two or more of these apps can hold validator keys on the same live network,
 * so starting them all could sign with one key twice.
 */
function sharesKeys(names) {
  const networks = names
    .map(getClient)
    .filter(c => c && c.holdsKeys && !(NETWORKS[c.network] && NETWORKS[c.network].retired))
    .map(c => c.network);
  return new Set(networks).size < networks.length;
}

/**
 * Home's to-do list from the health findings: the same order, but the stopped
 * apps of one severity become one entry. Each keeps its own Start button
 * inside it; there is no "start all" on purpose (see sharesKeys).
 *
 * @returns {Array} [{ id, severity, title, finding }] or, for a group,
 *   [{ id, severity, title, names, apps: [{ finding, pkg, name }], sharesKeys }]
 */
export function todoItems(findings, packages) {
  const stopped = (findings || []).filter(canJoin);
  const bySeverity = s => stopped.filter(f => f.severity === s);
  const done = new Set();
  const items = [];

  for (const f of findings || []) {
    const group = canJoin(f) ? bySeverity(f.severity) : [];
    if (group.length < 2) {
      const pkg = isStopped(f) && (packages || []).find(p => p && p.name === f.appId);
      items.push({ id: f.id, severity: f.severity, title: pkg ? `${shortTitle(pkg)} is stopped` : f.title, finding: f });
      continue;
    }
    if (done.has(f.severity)) continue;
    done.add(f.severity);
    const apps = group.map(finding => {
      const pkg = (packages || []).find(p => p && p.name === finding.appId) || { name: finding.appId };
      return { finding, pkg, name: shortTitle(pkg) };
    });
    const kind = f.severity === "critical" ? "staking apps" : bySeverity("critical").length ? "other apps" : "apps";
    items.push({
      id: `stopped-apps:${f.severity}`,
      severity: f.severity,
      title: `${group.length} ${kind} are stopped`,
      names: joinNames(apps.map(a => a.name)),
      apps,
      sharesKeys: sharesKeys(group.map(g => g.appId)),
    });
  }
  return items;
}

export const isProblem = item => item.severity !== "info";

/**
 * The one sentence at the top of Home.
 *
 * @param {boolean} catchingUp a client is still syncing: no problem, but
 *   "healthy" alone would promise a validator that already works
 */
export function homeHeadline(items, { catchingUp = false } = {}) {
  const problems = items.filter(isProblem);
  if (!problems.length) return catchingUp ? "Your AVADO is healthy and still syncing" : "Your AVADO is healthy";
  const one = problems.length === 1;
  return problems.some(p => p.severity === "critical")
    ? one ? "One problem to fix" : `${problems.length} problems to fix`
    : one ? "One thing needs your attention" : `${problems.length} things need your attention`;
}
