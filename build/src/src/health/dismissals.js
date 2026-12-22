import { clientsByRole, PROMETHEUS_PACKAGE, ROLES } from "./clients";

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
  const s = read();
  s.add(id);
  write(s);
}

// The app a "is stopped" finding is about, null for every other finding.
export function stoppedApp(id) {
  if (id === "monitoring-stopped") return PROMETHEUS_PACKAGE;
  return String(id).startsWith(STOPPED) ? String(id).slice(STOPPED.length) : null;
}

/**
 * What the owner may put away on Home: tips, and an app they stopped on
 * purpose (an old client after moving to another one). Such a finding is
 * remembered only until the app runs again (forgetStoppedApps), so an app
 * that stops by itself later is always reported.
 */
export const canDismiss = f => Boolean(f && (f.dismissable || stoppedApp(f.id)));

const LACKS_THE_OTHER_CLIENT = {
  "consensus-without-execution": ROLES.CONSENSUS,
  "execution-without-consensus": ROLES.EXECUTION,
};

/**
 * Home leaves a finding out when the owner put it away, and "X has no
 * execution client" when every client it is about was stopped on purpose.
 */
export function isPutAway(finding, packages) {
  if (canDismiss(finding) && isDismissed(finding.id)) return true;
  const [rule, network] = String(finding.id).split(":");
  if (!LACKS_THE_OTHER_CLIENT[rule]) return false;
  const about = clientsByRole(packages, LACKS_THE_OTHER_CLIENT[rule]).filter(({ client }) => client.network === network);
  return about.length > 0 && about.every(({ pkg }) => pkg.running === false && isDismissed(STOPPED + pkg.name));
}

/** Forgets "I stopped it on purpose" for the apps that run. True when there was one. */
export function forgetStoppedApps(runningNames) {
  const s = read();
  const back = [...s].filter(id => runningNames.includes(stoppedApp(id)));
  if (!back.length) return false;
  back.forEach(id => s.delete(id));
  write(s);
  return true;
}
export const undismissAll = () => write(new Set());
