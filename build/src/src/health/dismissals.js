import { clientsByRole, getClient, PROMETHEUS_PACKAGE, ROLES } from "./clients";

const KEY = "avado.dismissedFindings";
const STOPPED = "app-stopped:";

function read() {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) || "[]"));
  } catch (e) {
    return new Set();
  }
}
function write(set) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  } catch (e) {
    // Private mode or blocked storage: dismissals last until reload.
  }
}
export const isDismissed = id => read().has(id);
export function dismiss(id) {
  // An app's earlier stops need no remembering
  const [finding, at] = String(id).split("@");
  write(new Set([...[...read()].filter(k => !(at && k.startsWith(`${finding}@`))), id]));
}

// The app a "is stopped" finding is about, null for every other finding.
export function stoppedApp(id) {
  if (id === "monitoring-stopped") return PROMETHEUS_PACKAGE;
  return String(id).startsWith(STOPPED) ? String(id).slice(STOPPED.length) : null;
}

// When this app's container stopped (getDiagnostics), null when not known
function stoppedAt(name, diagnostics) {
  const c = ((diagnostics && diagnostics.containers) || []).find(x => x && x.id === name);
  return c && typeof c.finishedAt === "string" && !c.finishedAt.startsWith("0001") ? c.finishedAt : null;
}

const runs = ({ pkg }) => pkg.running !== false;

// A client that another, running client of its network cannot work without
function isNeeded(name, packages) {
  const client = getClient(name);
  if (!client) return false;
  const onNetwork = role => clientsByRole(packages, role).filter(c => c.client.network === client.network && runs(c));
  const consensus = onNetwork(ROLES.CONSENSUS);
  if (client.role === ROLES.EXECUTION) return consensus.length > 0 && onNetwork(ROLES.EXECUTION).length === 0;
  // Prysm's validator app needs a beacon chain app
  return Boolean(client.followsChain) && consensus.length > 0 && !consensus.some(c => c.client.followsChain);
}

/**
 * What to remember when the owner puts this finding away on Home, null when
 * they may not: a tip by its id, an app they stopped on purpose (an old
 * client after moving to another one) by its id and the moment it stopped.
 * So only that one stop is put away: when the app has run again and stops
 * by itself, that is another moment and Home reports it, whichever browser
 * was open in between.
 */
export function dismissKey(finding, { packages, diagnostics } = {}) {
  if (!finding) return null;
  if (finding.dismissable) return finding.id;
  const app = stoppedApp(finding.id);
  const at = app && stoppedAt(app, diagnostics);
  return at && !isNeeded(app, packages) ? `${finding.id}@${at}` : null;
}

const LACKS_THE_OTHER_CLIENT = {
  "consensus-without-execution": ROLES.CONSENSUS,
  "execution-without-consensus": ROLES.EXECUTION,
};

/**
 * Home leaves a finding out when the owner put it away, and "X has no
 * execution client" when every client it is about was stopped on purpose.
 */
export function isPutAway(finding, context) {
  const key = dismissKey(finding, context);
  if (key) return isDismissed(key);
  const [rule, network] = String(finding.id).split(":");
  if (!LACKS_THE_OTHER_CLIENT[rule]) return false;
  const about = clientsByRole(context.packages, LACKS_THE_OTHER_CLIENT[rule]).filter(({ client }) => client.network === network);
  return about.length > 0 && about.every(c => !runs(c) && isPutAway({ id: STOPPED + c.pkg.name }, context));
}
export function undismiss(id) {
  const s = read();
  s.delete(id);
  write(s);
}
export const undismissAll = () => write(new Set());
